import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openEvidenceSession } from "../evidence/session.ts";
import type { Chokepoint } from "../tools/chokepoint.ts";
import { applyReplacements } from "../tools/file-edit.ts";
import { runLoop } from "./loop.ts";
import { progress, stopAt } from "./progress.ts";
import { initialRecord } from "./requirement-record.ts";
import { bash, noChecks, scripted } from "./test-doubles.ts";

const one = 'import { runVitest, type VitestRunOptions } from "./vitest-run.js";';
const two =
  'import { runVitest } from "./vitest-run.js";\nimport type { VitestRunOptions } from "./vitest-run.js";';
const edit = (from: string, to: string) =>
  `\`\`\`edit src/adapters/vitest-run.test.ts\n<<<<<<< SEARCH\n${from}\n=======\n${to}\n>>>>>>> REPLACE\n\`\`\``;

/** One import split into two lines and joined again, as a recorded run did for twenty turns. */
const split = edit(one, two);
const joined = edit(two, one);

/** A one-file tree the edits apply to, its diff the file's text, so a state is its content. */
function oneFile(): { readonly chokepoint: Chokepoint; readonly diff: () => Promise<string> } {
  let text = `${one}\n\ndescribe("runVitest", () => {});\n`;
  let calls = 0;
  return {
    diff: async () => text,
    chokepoint: {
      ...noChecks(),
      async run() {
        calls += 1;
        return { decision: "allowed", output: "", exitCode: 0, record: `sha256:${calls}` };
      },
      async edit(change) {
        calls += 1;
        if (change.mode !== "edit") throw new Error("the recorded run sent edit blocks only");
        const next = applyReplacements(text, change.pairs);
        if ("refused" in next) {
          return {
            decision: "failed",
            output: next.refused,
            exitCode: null,
            record: `sha256:${calls}`,
          };
        }
        text = next.text;
        return { decision: "allowed", output: "edited", exitCode: 0, record: `sha256:${calls}` };
      },
    },
  };
}

async function loopOver(model: ReturnType<typeof scripted>, tree: ReturnType<typeof oneFile>) {
  const root = await mkdtemp(join(tmpdir(), "progress-"));
  const task = "runVitest should report a suite that fails to load as failedToRun; add a test.";
  return runLoop({
    task,
    model,
    chokepoint: tree.chokepoint,
    evidence: await openEvidenceSession({
      root: join(root, "sessions"),
      sessionId: "s",
      now: Date.now,
    }),
    environment: "",
    instructions: "",
    record: initialRecord(task),
    status: async () => "",
    diff: tree.diff,
    verify: async () => {
      throw new Error("the recorded run did not mark the task complete in these turns");
    },
    maxSteps: 60,
    maxTokens: 100_000_000,
    turnTokens: 1000,
    turnTime: () => ({ leftMs: Number.POSITIVE_INFINITY, wallMs: Number.POSITIVE_INFINITY }),
    contextTokens: 32_768,
    outputs: { directory: join(root, ".swarm", "outputs"), root },
    log: () => {},
  });
}

const stalled = (what: string) =>
  `${stopAt} turns in a row showed nothing new and changed neither the tree, the requirements nor any check's result; the last was ${what}`;

describe("a working tree that keeps going back to where it was", () => {
  it("stops the recorded split-and-join cycle as no progress instead of running to the budget", async () => {
    const model = scripted(Array.from({ length: 60 }, (_, at) => (at % 2 === 0 ? split : joined)));
    const ran = await loopOver(model, oneFile());
    expect(ran).toMatchObject({
      stop: "no-progress",
      reason: stalled("an edit that left the tree in a state it had already been in"),
      // The first split is a state the run had not had; every turn after it is a return.
      steps: 1 + stopAt,
    });
    expect(model.seen[5]?.at(-1)?.content).toContain("Your last 4 turns showed nothing new");
  });

  it("lets a change be undone once and a new one made", async () => {
    const model = scripted([split, joined, edit(one, `${one}\n// a new line`), bash("ls")]);
    const ran = await loopOver(model, oneFile());
    // The first `ls` after the new change shows something; each one after it shows the same.
    expect(ran.steps).toBe(4 + stopAt);
    expect(ran.reason).toBe(stalled("a command that printed what the run had already seen"));
  });
});

describe("replies in no form", () => {
  it("end the run as unusable once they are all the stall holds", async () => {
    const ran = await loopOver(scripted(["I will look at the file next."]), oneFile());
    expect(ran).toMatchObject({ stop: "unusable-replies", steps: stopAt });
    expect(ran.reason).toMatch(/^6 replies in a row followed no reply form: /);
  });

  it("count toward no progress among other turns that got nowhere", async () => {
    const model = scripted([bash("ls"), "Next I will edit.", bash("ls"), "Next I will edit."]);
    const ran = await loopOver(model, oneFile());
    // The first `ls` shows something; the same listing again, and a reply in no form, do not.
    expect(ran).toMatchObject({ stop: "no-progress", steps: 1 + stopAt });
  });
});

describe("the one count", () => {
  const turns = (signatures: readonly (string | null)[]) => {
    const tracker = progress();
    tracker.seed("base");
    return signatures.map((signature) => tracker.turn(signature, "a turn").turns);
  };

  it("counts a signature the run has had, the base included, and starts again on a new one", () => {
    expect(turns(["a", "b", "b", "a", "c", "a", "c", "base"])).toEqual([0, 0, 1, 2, 0, 1, 2, 3]);
  });

  it("counts a reply that attempted nothing, whatever state it left", () => {
    expect(turns([null, null, "a", null])).toEqual([1, 2, 0, 1]);
  });

  it("names what the stall was made of only where every turn of it was one thing", () => {
    const tracker = progress();
    tracker.seed("base");
    expect(tracker.turn("base", "a reread").only).toBe("a reread");
    expect(tracker.turn(null, "a reply in no form")).toMatchObject({ turns: 2, only: null });
    tracker.turn("new", "a change");
    expect(tracker.turn(null, "a reply in no form").only).toBe("a reply in no form");
  });
});
