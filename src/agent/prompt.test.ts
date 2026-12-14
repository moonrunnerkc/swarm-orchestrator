import { describe, expect, it } from "vitest";
import {
  completionMarker,
  firstBlockEnd,
  parseReply,
  readReply,
  stepsLeftNotice,
  systemPrompt,
  timeLeftNotice,
  truncate,
} from "./prompt.ts";
import { bash } from "./test-doubles.ts";

describe("reading a reply", () => {
  it("takes the one bash block as the command", () => {
    expect(parseReply("Let me look.\n```bash\nls -la\n```")).toEqual({
      kind: "command",
      command: "ls -la",
    });
  });

  it("takes the marker alone as completion", () => {
    expect(parseReply(`All done.\n${completionMarker}\n`)).toEqual({ kind: "complete" });
  });

  it("takes the first of two blocks and says the rest was dropped", () => {
    expect(parseReply("```bash\nls\n```\n```bash\nrm -rf src\n```")).toEqual({
      kind: "command",
      command: "ls",
      dropped: true,
    });
    const then = "```bash\nls src\n```\n\nThen the record:\n\n```requirements\n[]\n```";
    expect(parseReply(then)).toEqual({ kind: "command", command: "ls src", dropped: true });
    expect(parseReply("```bash\nls\n```\n```requirements\n[]\n```")).toMatchObject({
      kind: "command",
      dropped: true,
    });
  });

  it("refuses a reply with neither a block nor the marker", () => {
    expect(parseReply("I think it works.").kind).toBe("malformed");
  });

  it("ends a streamed reply where its first block closes and another opens", () => {
    const first = "```bash\nls src\n```";
    expect(firstBlockEnd(first)).toBeNull();
    expect(firstBlockEnd(`${first}\n\nNow I will`)).toBeNull();
    expect(firstBlockEnd(`${first}\n\n\`\`\`edit a.ts\n<<<<`)).toBe(first.length);
    // Notes in a bash block of comments are not the turn: the block after them is.
    expect(firstBlockEnd("```bash\n# plan\n```\n\n```bash\nls\n```")).toBeNull();
  });

  it("never runs a first block that a fence in its own text may have closed early", () => {
    const fenceInside = "# Title\n\n```\n\n```bash\nnpm test\n```\n\nmore";
    for (const reply of [
      `\`\`\`write README.md\n${fenceInside}\n\`\`\``,
      `\`\`\`bash\ncat > README.md <<'EOF'\n${fenceInside}\nEOF\n\`\`\``,
      "```edit a.md\n<<<<<<< SEARCH\nx\n=======\n```\n\n```bash\nls\n```\n>>>>>>> REPLACE\n```",
    ]) {
      expect(firstBlockEnd(reply)).toBeNull();
      expect(parseReply(reply).kind).toBe("malformed");
    }
  });

  it("takes a requirements block, with or without the marker beside it", () => {
    const json = '[{"id": "R1", "text": "t", "kind": "fix"}]';
    expect(parseReply(`\`\`\`requirements\n${json}\n\`\`\``)).toEqual({
      kind: "requirements",
      json,
      complete: false,
    });
    expect(parseReply(`\`\`\`requirements\n${json}\n\`\`\`\n${completionMarker}`)).toMatchObject({
      complete: true,
    });
  });

  it("reads the marker put in a bash block, bare or echoed, as completion, and nothing more", () => {
    for (const body of [
      completionMarker,
      `echo ${completionMarker}`,
      `echo "${completionMarker}"`,
    ]) {
      expect(parseReply(`\`\`\`bash\n${body}\n\`\`\``)).toEqual({ kind: "complete" });
    }
    expect(parseReply(`\`\`\`bash\nnpm test && echo ${completionMarker}\n\`\`\``).kind).toBe(
      "command",
    );
  });
});

describe("reading an edit or write block", () => {
  // A model can read a placeholder such as `path/to/file` as a field name and write
  // ```edit path=src/adversarial/fs-walk.ts; the forms show a file as it is named.
  it("shows each block's fence line with a file name, not a placeholder a model reads as a field", () => {
    expect(systemPrompt).toContain("```edit src/app.ts\n");
    expect(systemPrompt).toContain("```write src/app.ts\n");
    expect(systemPrompt).not.toMatch(/```(edit|write) path/);
  });

  const edit = "```edit src/a.ts\n<<<<<<< SEARCH\n  a\n=======\n  b\n>>>>>>> REPLACE\n```";

  it("takes an edit block as the file and its pairs, indentation kept", () => {
    expect(parseReply(`Now the fix.\n${edit}`)).toEqual({
      kind: "edit",
      edit: { mode: "edit", path: "src/a.ts", pairs: [{ search: "  a", replace: "  b" }] },
    });
  });

  it("takes a write block of four backticks whose text holds a fence of three", () => {
    const text = "# Title\n\n```bash\nnpm test\n```";
    expect(parseReply(`\`\`\`\`write README.md\n${text}\n\`\`\`\``)).toEqual({
      kind: "edit",
      edit: { mode: "write", path: "README.md", content: `${text}\n` },
    });
  });

  it("refuses a write block its own text closed early, rather than write half of it", () => {
    for (const reply of [
      "```write README.md\n# Title\n```bash\nnpm test\n```\n```",
      "```write README.md\n# Title\n```\nmore text\n```",
    ]) {
      expect(parseReply(reply)).toMatchObject({
        kind: "malformed",
        reason: expect.stringContaining("fence the block with four"),
      });
    }
  });

  it("asks for one block a reply when two whole blocks arrive, without the fence advice", () => {
    const write = (path: string) => `\`\`\`write ${path}\nx\n\`\`\``;
    expect(parseReply(`${write("a.py")}\n\n${write("b.py")}`)).toEqual({
      kind: "malformed",
      reason:
        "the reply has more than one fenced block; send one block a reply, and the next in the next",
    });
  });

  // A model may send two edit blocks for one file in one reply. Refused for two blocks each
  // time, the run would end as unusable replies. One file's edit blocks are one edit: its pairs,
  // in the order sent.
  it("reads edit blocks for one file as one edit, their pairs in order", () => {
    const pair = (search: string, replace: string) =>
      `\`\`\`edit t.py\n<<<<<<< SEARCH\n${search}\n=======\n${replace}\n>>>>>>> REPLACE\n\`\`\``;
    expect(parseReply(`${pair("a = 1", "a = 2")}\n\n${pair("b = 1", "b = 2")}`)).toEqual({
      kind: "edit",
      edit: {
        mode: "edit",
        path: "t.py",
        pairs: [
          { search: "a = 1", replace: "a = 2" },
          { search: "b = 1", replace: "b = 2" },
        ],
      },
    });
    // Another file's block, or a second whole write, is a second change.
    const other = pair("c = 1", "c = 2").replace("edit t.py", "edit u.py");
    expect(parseReply(`${pair("a = 1", "a = 2")}\n${other}`)).toMatchObject({
      kind: "edit",
      edit: { path: "t.py", pairs: [{ search: "a = 1", replace: "a = 2" }] },
      dropped: true,
    });
  });

  it("takes an edit block before another block as the turn", () => {
    expect(parseReply(`${edit}\n\`\`\`bash\nls\n\`\`\``)).toMatchObject({
      kind: "edit",
      dropped: true,
    });
  });

  // A model may send its fix as an edit block after a bash block of comments alone; refused for
  // two blocks, the run can stop with the fix unsent.
  it("reads a bash block of comments alone beside another block as prose", () => {
    const notes = "# First, fix the internal import\n\n# It was: x";
    expect(parseReply(`${bash(notes)}\n\n${edit}`)).toMatchObject({ kind: "edit" });
    // Alone, it is still the command it was: it runs, and prints nothing.
    expect(parseReply(bash(notes))).toEqual({ kind: "command", command: notes });
    // A block that runs something is a block, comments or not.
    expect(parseReply(`${bash("# look\nls")}\n${edit}`)).toMatchObject({
      kind: "command",
      dropped: true,
    });
  });

  it("describes both blocks in the system prompt", () => {
    expect(systemPrompt).toContain("```edit src/app.ts");
    expect(systemPrompt).toContain("```write src/app.ts");
  });
});

describe("reading a reply a server split", () => {
  it("reads the content first, and the reasoning beside it only when the content holds no reply form", () => {
    expect(readReply("```bash\nls\n```", "```bash\npwd\n```")).toEqual({
      text: "```bash\nls\n```",
      parsed: { kind: "command", command: "ls" },
      fromReasoning: false,
    });
    expect(readReply("I'll look.", "```bash\nls\n```")).toEqual({
      text: "```bash\nls\n```\n\nI'll look.",
      parsed: { kind: "command", command: "ls" },
      fromReasoning: true,
    });
  });

  it("leaves a reply with no form in either part, or no reasoning at all, as the content", () => {
    expect(readReply("I'll look.", "Thinking about it.")).toMatchObject({
      text: "I'll look.",
      parsed: { kind: "malformed" },
      fromReasoning: false,
    });
    expect(readReply("I'll look.", undefined)).toMatchObject({
      text: "I'll look.",
      fromReasoning: false,
    });
  });
});

describe("the output cap", () => {
  it("keeps the start and the end of long output and says how much went", () => {
    const text = `${"a".repeat(8000)}${"b".repeat(8000)}`;
    const cut = truncate(text, 1000);
    expect(cut.startsWith("a".repeat(500))).toBe(true);
    expect(cut.endsWith("b".repeat(500))).toBe(true);
    expect(cut).toContain("15000 bytes omitted");
  });
});

describe("the system prompt", () => {
  it("keeps the change to the task's scope, its files and the versions it states", () => {
    expect(systemPrompt).toContain("Change only what the task needs");
    expect(systemPrompt).toContain("keep\nto the versions and limits it states");
    // The answer to a task about a published project is one download away; it is not the work.
    expect(systemPrompt).toContain("never fetch this project's other releases, repository or pull");
    expect(systemPrompt).toContain("a range such as 9.x where the\n   task gives one");
  });
});

// A run spent its last steps checking the base, never verified a finished change, and stashed it.
describe("the notice that the turns are running out", () => {
  it("comes once, a fifth of the way from the end and at most ten turns out, and not on short runs", () => {
    expect(stepsLeftNotice(10, 60)).toContain("10 turns remain of 60");
    expect(stepsLeftNotice(11, 60)).toBeNull();
    expect(stepsLeftNotice(9, 60)).toBeNull();
    expect(stepsLeftNotice(4, 20)).toContain("4 turns remain of 20");
    expect(stepsLeftNotice(0, 3)).toBeNull();
    expect(stepsLeftNotice(10, 60)).toContain("mark the task complete");
  });
});

// On a slow model the hour ends before the steps do: two held-back runs stopped on time with no
// verification asked for.
describe("the notice that the time is running out", () => {
  it("comes when a fifth of the wall budget remains for turns, and never without a budget", () => {
    const minute = 60_000;
    expect(timeLeftNotice(12 * minute, 60 * minute)).toContain("About 12 minutes remain");
    expect(timeLeftNotice(13 * minute, 60 * minute)).toBeNull();
    expect(timeLeftNotice(5 * minute, Number.POSITIVE_INFINITY)).toBeNull();
    expect(timeLeftNotice(12 * minute, 60 * minute)).toContain("mark the task complete");
  });
});

// The marker as a fence of its own, alone or after a requirements block, must not read as no
// reply form, or the run ends as unusable replies with the change done.
describe("the completion marker written as a fence", () => {
  it("reads it as the marker, alone or after a requirements block", () => {
    expect(parseReply("```SWARM_TASK_COMPLETE\n```")).toEqual({ kind: "complete" });
    expect(parseReply("The build succeeds.\n\n```SWARM_TASK_COMPLETE\n```")).toEqual({
      kind: "complete",
    });
    expect(parseReply("```SWARM_TASK_COMPLETE```")).toEqual({ kind: "complete" });
    expect(
      parseReply(
        '```requirements\n[{"id": "R1", "text": "x"}]\n```\n\n```SWARM_TASK_COMPLETE\n```',
      ),
    ).toEqual({ kind: "requirements", json: '[{"id": "R1", "text": "x"}]', complete: true });
  });
});
