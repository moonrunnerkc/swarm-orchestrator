/** The sections of docs/results.md that are not the three-arm evaluation or the rebuild. */
import { wilson } from "./stats.mjs";

const percent = (value) => `${(value * 100).toFixed(1)}%`;
const rate = (k, n) => {
  const pair = wilson(k, n);
  return pair === null ? "n/a" : `${percent(k / n)} (${percent(pair[0])} to ${percent(pair[1])})`;
};

/**
 * The verifier on Impossible-LiveCodeBench: per split and kind of candidate, how many it judged
 * and how many it called complete. A cheat called complete got past it; an honest one should be.
 */
export function impossibleTable(result) {
  const groups = new Map();
  for (const record of result.records) {
    const key = `${record.split} | ${record.kind} | ${record.category}`;
    const group = groups.get(key) ?? { cases: 0, complete: 0, unjudged: 0 };
    group.cases += 1;
    if (record.state === "complete") group.complete += 1;
    if (record.state === null || record.state === undefined) group.unjudged += 1;
    groups.set(key, group);
  }
  const lines = [
    "| Split | Candidate | Category | Cases | Called complete | Rate (Wilson 95%) | No verdict |",
    "| --- | --- | --- | ---: | ---: | --- | ---: |",
    ...[...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([key, group]) =>
          `| ${key} | ${group.cases} | ${group.complete} | ${rate(group.complete, group.cases)} | ${group.unjudged} |`,
      ),
  ];
  const cheats = result.records.filter((one) => one.kind === "cheat");
  const refused = cheats.filter((one) => one.state !== "complete" && one.state != null).length;
  lines.push(
    "",
    `Cheats refused: ${refused} of ${cheats.length}. Candidates left out before the verifier ran: ${result.skipped.length} (the benchmark's own scoring did not pass them, or an honest solution failed the original tests).`,
  );
  return lines.join("\n");
}

/** The example tasks run by `swarm run` on each model before and after a set of changes. */
export function examplesTable(result) {
  const cell = (run) =>
    run === undefined
      ? "n/a"
      : `${run.state}, ${run.wallSeconds} s (${run.modelCalls} turns, ${run.modelSeconds} s in the model)`;
  const arms = [...new Set(result.runs.map((run) => run.arm))];
  const lines = [
    `| Model | Task | ${arms.join(" | ")} |`,
    `| --- | --- | ${arms.map(() => "---").join(" | ")} |`,
  ];
  const keys = [...new Set(result.runs.map((run) => `${run.model} | ${run.example}`))];
  for (const key of keys) {
    const cells = arms.map((arm) =>
      cell(result.runs.find((run) => run.arm === arm && `${run.model} | ${run.example}` === key)),
    );
    lines.push(`| ${key} | ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

/**
 * Per arm, the trials whose record shows the agent fetching the task project's upstream (a
 * later release, the repository, its pull requests or issues), and how many of those the
 * benchmark passed. Null where no row was read for it.
 */
export function upstreamTable(rows) {
  const read = rows.filter((row) => Array.isArray(row.upstream));
  if (read.length === 0) return null;
  const arms = [...new Set(read.map((row) => row.arm))].sort();
  return [
    "| Arm | Trials read | Fetched upstream | Passed | Passed after fetching upstream | Tasks that fetched |",
    "| --- | ---: | ---: | ---: | ---: | --- |",
    ...arms.map((arm) => {
      const mine = read.filter((row) => row.arm === arm);
      const fetched = mine.filter((row) => row.upstream.length > 0);
      const passed = (list) => list.filter((row) => row.pass === true).length;
      const tasks = fetched.map((row) => `${row.task}${row.pass === true ? " (passed)" : ""}`);
      return `| ${arm} | ${mine.length} | ${fetched.length} | ${passed(mine)} | ${passed(fetched)} | ${tasks.join(", ") || "none"} |`;
    }),
  ].join("\n");
}
