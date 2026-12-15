import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openEvidenceSession } from "../evidence/session.ts";
import type { Chokepoint } from "../tools/chokepoint.ts";
import recorded from "./fixtures/no-progress-2026-11-02.json" with { type: "json" };
import { type LoopOptions, runLoop } from "./loop.ts";
import { initialRecord } from "./requirement-record.ts";
import { bash, noEdits, scripted } from "./test-doubles.ts";

/**
 * Two recorded cycles, replayed from their ledgers: 36 passing runs of one vitest file, each
 * printing its own clock, and 29 copies of one requirements block sent without the completion
 * marker. Each ran to the 60-step budget.
 */
async function replayOptions(
  model: LoopOptions["model"],
  chokepoint: Chokepoint,
  task: string,
): Promise<LoopOptions> {
  const root = await mkdtemp(join(tmpdir(), "no-progress-"));
  return {
    task,
    model,
    chokepoint,
    evidence: await openEvidenceSession({
      root: join(root, "sessions"),
      sessionId: "s",
      now: Date.now,
    }),
    environment: "",
    instructions: "",
    record: initialRecord(task),
    status: async () => "",
    diff: async () => "",
    verify: async () => {
      throw new Error("the recorded run never marked the task complete");
    },
    maxSteps: 60,
    maxTokens: 100_000_000,
    turnTokens: 1000,
    turnTime: () => ({ leftMs: Number.POSITIVE_INFINITY, wallMs: Number.POSITIVE_INFINITY }),
    contextTokens: 32_768,
    outputs: { directory: join(root, ".swarm", "outputs"), root },
    log: () => {},
  };
}

describe("one passing vitest file, run 36 times", () => {
  const { command, runs } = recorded.vitest;

  it("printed 36 different outputs for one unchanged result", () => {
    expect(runs).toHaveLength(36);
    expect(new Set(runs.map((run) => run.output)).size).toBe(36);
  });

  it("stops as no progress once six runs in a row printed the first one's result", async () => {
    let at = 0;
    const replay: Chokepoint = {
      ...noEdits,
      async run(ran) {
        expect(ran).toBe(command);
        const output = runs[at]?.output ?? "";
        at += 1;
        return { decision: "allowed", output, exitCode: 0, record: `sha256:${at}` };
      },
    };
    const model = scripted([bash(command)], { counts: "unreported" });
    const ran = await runLoop(await replayOptions(model, replay, "Rerun the walker's tests."));
    expect(ran).toMatchObject({
      stop: "no-progress",
      reason:
        "6 turns in a row showed nothing new and changed neither the tree, the requirements nor any check's result; the last was a command that printed what the run had already seen",
      steps: 7,
    });
    expect(model.seen[2]?.at(-1)?.content).toContain("This is the command you ran at turn");
  });
});

describe("one requirements block, resent without the marker", () => {
  const { task, replies, outputs } = recorded.requirements;
  const replay: Chokepoint = {
    ...noEdits,
    async run(command) {
      const output = outputs[command as keyof typeof outputs];
      if (output === undefined) throw new Error(`not in the recording: ${command}`);
      return { decision: "allowed", ...output, record: "sha256:recorded" };
    },
  };

  it("sent the same block 29 times running after a command between the first two", () => {
    const blocks = replies.map((one) => /```requirements\n([\s\S]*?)\n```/.exec(one.reply)?.[1]);
    expect(blocks[1]).toBeUndefined();
    expect(new Set(blocks.slice(2))).toEqual(new Set([blocks[0]]));
    expect(blocks.slice(2)).toHaveLength(29);
  });

  it("stops as no progress on blocks that leave the record as it was, keeping the record", async () => {
    const model = scripted(
      replies.map((one) => one.reply),
      { counts: "unreported" },
    );
    const ran = await runLoop(await replayOptions(model, replay, task));
    expect(ran).toMatchObject({
      stop: "no-progress",
      reason:
        "6 turns in a row showed nothing new and changed neither the tree, the requirements nor any check's result; the last was a requirements block that left the record as it was",
      // The first block and the command after it each moved the run; six blocks after did not.
      steps: 8,
      verifications: 0,
    });
    expect(ran.record.requirements.map((one) => one.evidence.tests)).toEqual([
      [
        { name: "walkRepo > should skip .venv directory" },
        { name: "walkRepo > should skip node_modules directory" },
      ],
    ]);
  });

  it("goes on when a block in a row changes the record", async () => {
    const first = replies[0]?.reply ?? "";
    const changed = first.replace(
      '"assumptions": []',
      '"assumptions": ["the tests run on vitest"]',
    );
    expect(changed).not.toBe(first);
    const model = scripted([first, changed, bash("your command here")], { counts: "unreported" });
    const ran = await runLoop({
      ...(await replayOptions(model, replay, task)),
      maxSteps: 4,
    });
    expect(ran).toMatchObject({ stop: "step-budget", steps: 4 });
  });
});

// At temperature 0 a model can send the same command turn after turn, each reply the one before
// it, and the run would end there with the fault in place.
describe("an exact repeat at temperature 0", () => {
  it("is followed by one sampled reply, since the same request would only be answered the same", async () => {
    const asked: boolean[] = [];
    const base = scripted([]);
    const model: LoopOptions["model"] = {
      ...base,
      async complete(messages, options) {
        asked.push(options.sampled === true);
        // Deterministic until sampled: the same read, then something else.
        const content = options.sampled === true ? bash("ls src") : bash("cat src/app.ts");
        return { ...(await base.complete(messages, options)), content };
      },
    };
    const outcome = { decision: "allowed" as const, output: "the file\n", exitCode: 0, record: "" };
    const chokepoint: Chokepoint = {
      run: async () => outcome,
      edit: noEdits.edit,
      check: noEdits.check,
    };
    const options = await replayOptions(model, chokepoint, "Restrict the route to its owner.");
    const ran = await runLoop({ ...options, maxSteps: 4 });
    expect(asked.slice(0, 3)).toEqual([false, false, true]);
    expect(ran.stop).not.toBe("no-progress");
  });

  it("asks for a reply without reasoning after a turn the reasoning took whole", async () => {
    const plain: boolean[] = [];
    const base = scripted([]);
    const model: LoopOptions["model"] = {
      ...base,
      async complete(messages, options) {
        plain.push(options.plain === true);
        const reply = await base.complete(messages, options);
        // Cut at the cap with nothing written, once; then a command.
        return plain.length === 1
          ? { ...reply, content: "", truncated: true }
          : { ...reply, content: bash(`ls src # ${plain.length}`) };
      },
    };
    const outcome = { decision: "allowed" as const, output: "the file\n", exitCode: 0, record: "" };
    const chokepoint: Chokepoint = {
      run: async () => outcome,
      edit: noEdits.edit,
      check: noEdits.check,
    };
    const options = await replayOptions(model, chokepoint, "Restrict the route to its owner.");
    await runLoop({ ...options, maxSteps: 3 });
    expect(plain).toEqual([false, true, false]);
  });

  // A model also goes round two or three reads, never the same one twice in a row, and with
  // only the last turn compared each of them passed for new.
  it("is recognized when the command was run some turns before, not only the last", async () => {
    const asked: boolean[] = [];
    const base = scripted([]);
    const round = [bash("cat src/app.ts"), bash("cat src/auth.ts")];
    const model: LoopOptions["model"] = {
      ...base,
      async complete(messages, options) {
        asked.push(options.sampled === true);
        const content = round[(asked.length - 1) % 2] ?? "";
        return { ...(await base.complete(messages, options)), content };
      },
    };
    const chokepoint: Chokepoint = {
      run: async (command) => ({
        decision: "allowed",
        output: `${command}: the file\n`,
        exitCode: 0,
        record: "",
      }),
      edit: noEdits.edit,
      check: noEdits.check,
    };
    const options = await replayOptions(model, chokepoint, "Restrict the route to its owner.");
    await runLoop({ ...options, maxSteps: 4 });
    // The third turn repeats the first: the fourth is sampled, and so is every reply after it
    // until a turn makes progress, since the first reply at temperature 0 is the repeat again.
    expect(asked).toEqual([false, false, false, true]);
    asked.length = 0;
    await runLoop({ ...options, maxSteps: 6 });
    expect(asked).toEqual([false, false, false, true, true, true]);
  });
});
