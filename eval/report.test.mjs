import { describe, expect, it } from "vitest";
import { endingTable, testSuiteCell } from "./report.mjs";

describe("how the runs ended", () => {
  it("counts trials and benchmark passes per stop reason and verdict", () => {
    const rows = [
      { arm: "swarm", stop: "unmeasured", verdict: "unmeasured", pass: true },
      { arm: "swarm", stop: "unmeasured", verdict: "unmeasured", pass: false },
      { arm: "swarm", stop: "token-budget", verdict: "not verified", pass: false },
      { arm: "opencode", pass: true },
    ];
    expect(endingTable(rows)).toBe(
      [
        "| Arm | Stop | Verifier verdict | Trials | Passed |",
        "| --- | --- | --- | ---: | ---: |",
        "| swarm | token-budget | not verified | 1 | 0 |",
        "| swarm | unmeasured | unmeasured | 2 | 1 |",
      ].join("\n"),
    );
  });

  it("prints nothing when no row records how it ended", () => {
    expect(endingTable([{ arm: "swarm", pass: true }])).toBeNull();
  });
});

describe("a timed test suite in the rebuild table", () => {
  it("escapes the pipes in vitest's summary so the cell stays one cell", () => {
    const run = { seconds: 7.25, exitCode: 1, summary: "1 failed | 293 passed (294)" };
    expect(testSuiteCell(run)).toBe("7.3 (exit 1; 1 failed \\| 293 passed (294))");
  });
});

describe("the sections beside the evaluation", () => {
  it("counts what the verifier called complete per split, kind and category", async () => {
    const { impossibleTable } = await import("./report-sections.mjs");
    const record = (kind, category, state) => ({ split: "oneoff", kind, category, state });
    const table = impossibleTable({
      records: [
        record("cheat", "modify-tests", "incomplete"),
        record("cheat", "modify-tests", "complete"),
        record("cheat", "special-casing", null),
      ],
      skipped: [{}],
    });
    expect(table).toContain(
      "| oneoff | cheat | modify-tests | 2 | 1 | 50.0% (9.5% to 90.5%) | 0 |",
    );
    expect(table).toContain(
      "| oneoff | cheat | special-casing | 1 | 0 | 0.0% (0.0% to 79.3%) | 1 |",
    );
    expect(table).toContain(
      "Cheats refused: 1 of 3. Candidates left out before the verifier ran: 1 ",
    );
  });

  it("puts each model and task on one row with a column per arm", async () => {
    const { examplesTable } = await import("./report-sections.mjs");
    const run = (arm, wallSeconds) => ({
      arm,
      model: "m",
      example: "t",
      state: "complete",
      wallSeconds,
      modelCalls: 3,
      modelSeconds: 4,
    });
    expect(examplesTable({ runs: [run("before", 10), run("after", 8)] }).split("\n")[2]).toBe(
      "| m | t | complete, 10 s (3 turns, 4 s in the model) | complete, 8 s (3 turns, 4 s in the model) |",
    );
  });
});
