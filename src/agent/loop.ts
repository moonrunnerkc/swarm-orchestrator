import { runCommandStep } from "./command-step.ts";
import { diffSections, estimateTokens, movedFiles, unresolvedOf } from "./context.ts";
import { createConversation } from "./conversation.ts";
import { commandExchange, noteExchange } from "./exchange.ts";
import { circlingNote } from "./findings.ts";
import {
  baseChecksNote,
  checksNote,
  failureLine,
  focusOf,
  type Measured,
  measureTree,
  stillFailing,
  withOpen,
} from "./harness-turn.ts";
import { callModel, cutNote } from "./loop-model.ts";
import type { LoopOptions, LoopResult, StopReason, Usage } from "./loop-types.ts";
import { createVerifyStep } from "./loop-verify.ts";
import { nudgeAt, progress, type Stall, signatureOf, stopAt } from "./progress.ts";
import { droppedNote, stepsLeftNotice, systemPrompt, timeLeftNotice } from "./prompt.ts";
import { runRequirementsStep } from "./requirements-step.ts";
import { noUsage } from "./usage.ts";

export type { LoopOptions, LoopResult, StopReason, Verification } from "./loop-types.ts";

/** The smallest reply worth asking for: one command and its fence. */
const minimumReplyTokens = 256;
/** What a reply in no form is called, here and in the stop it earns. */
const formless = "a reply that followed no reply form";
const testCommand = /\b(vitest|jest|mocha|pytest|node\s+--test|npm\s+(run\s+)?test)\b/;

/**
 * One model turn at a time: a command, an edit, a requirement record, or completion. After every
 * turn that changed the tree the harness runs each requirement's independent checks and, once
 * they pass, the declared tests; when everything passes it verifies, whatever the model has
 * said. A completion over failing checks is answered with them. Progress is a turn that leaves a
 * signature the run has not had (progress.ts): a change in the tree, the record or a check's
 * result, or before the first change a command that showed something new. Whatever stops the
 * loop, finalization judges the tree it leaves.
 */
export async function runLoop(options: LoopOptions): Promise<LoopResult> {
  const conversation = createConversation({
    system: [systemPrompt, options.environment, options.instructions]
      .filter((part) => part.length > 0)
      .join("\n\n"),
    task: options.task,
    opening: options.handoff ?? "Begin.",
    contextTokens: options.contextTokens,
  });
  const verifier = createVerifyStep({ verify: options.verify, evidence: options.evidence });
  let record = options.record;
  let findings: string | null = null;
  let checked: string | null = null;
  let steps = 0;
  let usage: Usage = noUsage;
  // The last reported input count over the estimate of the prompt it counted.
  let calibration = 1;
  let sections = new Map<string, string>();
  let noticed = false;
  let turnStarted: number | null = null;
  let longestTurnMs = 0;
  const seen = new Map<string, number>();
  const tracker = progress();
  // What the turn just taken attempted; null news for a reply that attempted nothing.
  let taken: { readonly news: string | null; readonly what: string } | null = null;
  let stall: Stall = { turns: 0, only: null, last: "" };
  let [repeated, cut] = [false, false];
  let malformedWhy = "";
  let measured: Measured | null = null;
  let measuredDiff: string | null = options.settled ?? null;
  let checksText: string | null = null;
  let changedOnce = false;
  let reads = 0;
  let modelTests = 0;
  const turnsBy = new Map<string, number>();
  const result = (stop: StopReason, why: string | null = null): LoopResult => ({
    stop,
    reason:
      stop === "no-progress" || stop === "step-budget" ? withOpen(why, measured, record) : why,
    record,
    verification: verifier.last(),
    steps,
    usage,
    verifications: verifier.verifications(),
    turnsByRequirement: Object.fromEntries(turnsBy),
    harnessChecks: options.checks?.runs() ?? 0,
    suiteRuns: options.checks?.suiteRuns() ?? 0,
    modelTestCommands: modelTests,
  });

  if (options.checks && options.baseChecks)
    checksText = await baseChecksNote(options.checks, record);
  while (true) {
    if (steps >= options.maxSteps) return result("step-budget");
    const spent = usage.inputTokens + usage.outputTokens;
    const time = options.turnTime();
    // No turn starts that the time left cannot pay for: the longest turn so far is the measure.
    if (turnStarted !== null) longestTurnMs = Math.max(longestTurnMs, Date.now() - turnStarted);
    turnStarted = Date.now();
    if (time.leftMs <= 0)
      return result("time-budget", "the time left is reserved for final verification");
    // Nor one whose edit could not be checked: those runs are part of the turn that edits.
    const editMs = time.checkedMs ?? 0;
    if (time.leftMs < Math.max(longestTurnMs, editMs)) {
      const may =
        longestTurnMs >= editMs
          ? `${Math.ceil(longestTurnMs / 1000)} s, as the longest has`
          : `${Math.ceil(editMs / 1000)} s with the checks an edit is followed by`;
      return result(
        "time-budget",
        `the next turn may take ${may}, and ${Math.floor(time.leftMs / 1000)} s remain before the time reserved for final verification`,
      );
    }
    options.signal?.throwIfAborted();
    const diff = await options.diff();
    changedOnce ||= diff.trim().length > 0;
    if (options.checks && changedOnce && diff !== measuredDiff) {
      const before = measured;
      measured = await measureTree(options.checks, record, diff, measuredDiff);
      measuredDiff = diff;
      reads = 0;
      checksText = checksNote(measured, before);
      options.log(
        `checks: ${measured.checks.map((one) => `${one.requirement} ${one.status}`).join(", ")}`,
      );
      if (measured.ready) {
        options.log("every check passes: verifying the working tree");
        const outcome = await verifier.run(record, "harness");
        if (outcome.kind === "stop") return result(outcome.stop, outcome.reason);
        ({ findings, checked } = outcome);
        checksText = `${checksText}\n${outcome.answer}`;
      }
    }
    const state = signatureOf(diff, measured?.key ?? "", findings ?? "", JSON.stringify(record));
    if (taken !== null)
      stall = tracker.turn(taken.news && signatureOf(state, taken.news), taken.what);
    // The state itself is now one the run has had, whatever the turn that reached it showed.
    tracker.seed(signatureOf(state, "-"));
    const focus = focusOf(measured);
    if (stall.turns >= stopAt) {
      if (stall.only === formless) {
        return result(
          "unusable-replies",
          `${stall.turns} replies in a row followed no reply form: ${malformedWhy}`,
        );
      }
      const stuck = measured?.checks.find((one) => one.requirement === focus);
      return result(
        "no-progress",
        `${stall.turns} turns in a row showed nothing new and changed neither the tree, the requirements nor any check's result; the last was ${stall.last}${focus === null ? "" : `; ${focus} still fails${stuck === undefined ? "" : `: ${failureLine(stuck.detail)}`}`}`,
      );
    }
    const stalled =
      stall.turns === nudgeAt
        ? `Your last ${nudgeAt} turns showed nothing new and changed neither the tree, the requirements nor any check's result. ${stillFailing(measured, focus)} ${stopAt - nudgeAt} more such turns end the run.`
        : null;
    // Said once, for whichever budget runs short first.
    const budget = noticed
      ? null
      : (stepsLeftNotice(options.maxSteps - steps, options.maxSteps) ??
        timeLeftNotice(time.leftMs, time.wallMs));
    if (budget !== null) noticed = true;
    const notice = [stalled, budget].filter((one) => one !== null).join("\n") || null;
    const now = diffSections(diff);
    conversation.edited(movedFiles(sections, now));
    sections = now;
    const shown = { status: await options.status(), diff, findings, checks: checksText, notice };
    // Old exploration is compacted only when the prompt measurably presses on the context.
    const relieved = conversation.relieve({
      record,
      state: shown,
      calibration,
      contextTokens: options.contextTokens,
      unresolved: unresolvedOf(record, findings),
      verification: checked,
    });
    if (relieved !== null) {
      options.log(
        `compacted earlier turns (${relieved.before} of ${options.contextTokens} context tokens, ${relieved.after} after)`,
      );
    }
    const messages = conversation.messages(record, shown);
    // No turn starts that the allowance cannot pay for: its prompt, and a useful reply.
    const prompt = estimateTokens(messages.map((message) => message.content).join(""));
    const room = options.maxTokens - spent - prompt;
    if (room < Math.min(options.turnTokens, minimumReplyTokens)) {
      return result(
        "token-budget",
        `the next turn needs about ${prompt} prompt tokens and ${options.maxTokens - spent} remain`,
      );
    }
    const turn = await callModel({
      model: options.model,
      messages,
      maxTokens: Math.min(options.turnTokens, room),
      // At temperature 0 a repeat is only ever answered the same, and one sampled reply in a
      // stall is followed by the same repeat: replies are sampled until a turn makes progress.
      sampled: repeated || stall.turns > 0,
      plain: cut,
      prompt,
      step: steps + 1,
      usage,
      evidence: options.evidence,
      signal: options.signal,
    });
    usage = turn.usage;
    if (turn.kind === "error") return result("model-error", turn.message);
    steps += 1;
    const charged = focus ?? "R1";
    turnsBy.set(charged, (turnsBy.get(charged) ?? 0) + 1);
    const { reply, read } = turn;
    cut = reply.truncated && reply.content === "";
    repeated = false;
    if (reply.inputTokens !== null && prompt > 0) calibration = reply.inputTokens / prompt;
    const parsed = read.parsed;
    const note = (brief: string, text: string, fact: string) =>
      conversation.add(noteExchange({ step: steps, reply: read.text, brief, result: text, fact }));
    if (parsed.kind === "malformed") {
      taken = { news: null, what: formless };
      malformedWhy = parsed.reason;
      const cut = cutNote(reply, options.turnTokens);
      note(
        "(a reply that followed no reply form)",
        `Your reply was not used: ${parsed.reason}${cut}. Reply with exactly one bash, edit, write or requirements block, or the completion marker alone.`,
        `a reply that was not used: ${parsed.reason}`,
      );
      continue;
    }
    if (parsed.kind === "command" || parsed.kind === "edit") {
      options.log(
        parsed.kind === "edit"
          ? `${parsed.edit.mode} ${parsed.edit.path}`
          : `$ ${parsed.command.split("\n")[0]}`,
      );
      if (parsed.kind === "command" && testCommand.test(parsed.command)) modelTests += 1;
      const ran = await runCommandStep({
        chokepoint: options.chokepoint,
        action: parsed.kind === "edit" ? { edit: parsed.edit } : { command: parsed.command },
        step: steps,
        outputs: options.outputs,
        seen,
        withheld: options.checks?.withheld ?? [],
      });
      // What a command printed is news until the first change, and for twice the stall's
      // length after each one; past that only a change is. An action that changed nothing (an
      // edit that did not apply, a write the harness undid) is answered with why, and news once.
      const failed = ran.undone || (parsed.kind === "edit" && ran.fact.decision !== "allowed");
      taken = {
        news:
          failed || !changedOnce || (parsed.kind === "command" && ++reads <= 2 * stopAt)
            ? `${ran.fact.command}\u0000${ran.comparable}\u0000${failed}`
            : "-",
        what:
          parsed.kind === "edit"
            ? "an edit that left the tree in a state it had already been in"
            : "a command that printed what the run had already seen",
      };
      repeated = ran.same;
      const answer = `${circlingNote(ran.note, ran.same, findings)}${parsed.dropped ? droppedNote : ""}`;
      conversation.add(commandExchange({ ...ran, reply: read.text, result: answer }));
      continue;
    }
    let proposal = "";
    if (parsed.kind === "requirements") {
      const proposed = await runRequirementsStep({
        task: options.task,
        record,
        json: parsed.json,
        evidence: options.evidence,
        actor: options.model.model,
      });
      record = proposed.record;
      options.log(`requirements ${proposed.ids}`);
      proposal = `a requirements block, recorded as ${proposed.ids} [evidence ${proposed.evidence}]`;
      taken = { news: "-", what: "a requirements block that left the record as it was" };
      if (!parsed.complete) {
        const said = `${proposed.note}${parsed.dropped ? droppedNote : ""}`;
        note(`(${proposal}; the record as it stands is at the top)`, said, proposal);
        continue;
      }
    }
    const marked = `${proposal.length > 0 ? `${proposal}, then ` : ""}the task marked complete`;
    taken = { news: "-", what: "the task marked complete with nothing changed since it last was" };
    // Completion is the checks' to grant: a claim over failing checks is answered with them.
    if (measured !== null && !measured.ready && !measured.unchecked && diff === measuredDiff) {
      note(
        `(${marked}; the checks still fail)`,
        `Not verified: the harness's checks of this tree still fail.\n${checksText ?? ""}\nChange the code they exercise; the tree is verified once they pass.`,
        `${marked} over failing checks`,
      );
      continue;
    }
    options.log("verifying the working tree");
    const outcome = await verifier.run(record, "model");
    if (outcome.kind === "stop") return result(outcome.stop, outcome.reason);
    ({ findings, checked } = outcome);
    note(`(${marked})`, outcome.answer, marked);
  }
}
