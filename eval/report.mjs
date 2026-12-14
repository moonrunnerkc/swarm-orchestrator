/**
 * Writes docs/results.md, the project's only page of measurements, from the results store under
 * eval/results/: every evaluation run, the latest smoke run, and every tamper evaluation. Every
 * number on the page is computed here from those files; nothing is carried over by hand.
 *
 *   node eval/report.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examplesTable, impossibleTable, upstreamTable } from "./report-sections.mjs";
import { mcnemar, wilson } from "./stats.mjs";

const root = resolve(import.meta.dirname, "..");
const resultsDir = join(root, "eval", "results");
const percent = (value) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
const interval = (pair) => (pair === null ? "n/a" : `${percent(pair[0])} to ${percent(pair[1])}`);

export function readRun(directory) {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .flatMap((name) =>
      readFileSync(join(directory, name), "utf8")
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line)),
    );
}

/** One row per arm, then a McNemar p-value per pair of arms over the tasks both judged. */
export function armTable(rows) {
  const arms = [...new Set(rows.map((row) => row.arm))].sort();
  const lines = [
    "| Arm | Tasks | Judged | Passed | pass@1 | Wilson 95% | Median wall (s) | Median tokens |",
    "| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |",
  ];
  for (const arm of arms) {
    const mine = rows.filter((row) => row.arm === arm);
    const judged = mine.filter((row) => row.pass !== null);
    const passed = judged.filter((row) => row.pass).length;
    const median = (values) => {
      const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
      return sorted.length === 0 ? null : sorted[Math.floor((sorted.length - 1) / 2)];
    };
    const wall = median(mine.map((row) => row.wallSeconds));
    const counted = mine.filter((row) => row.tokens !== null);
    const tokens =
      counted.length === 0
        ? "n/a"
        : `${median(counted.map((row) => row.tokens))} (${counted.length} reported)`;
    const rate = judged.length === 0 ? null : passed / judged.length;
    lines.push(
      `| ${arm} | ${mine.length} | ${judged.length} | ${passed} | ${percent(rate)} | ${interval(wilson(passed, judged.length))} | ${wall ?? "n/a"} | ${tokens} |`,
    );
  }
  const pairs = [
    "",
    "| Pair | Both judged | First only | Second only | McNemar p |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (let i = 0; i < arms.length; i += 1) {
    for (let j = i + 1; j < arms.length; j += 1) {
      const key = (row) => `${row.suite}/${row.task}`;
      const second = new Map(
        rows
          .filter((row) => row.arm === arms[j] && row.pass !== null)
          .map((row) => [key(row), row.pass]),
      );
      const both = rows.filter(
        (row) => row.arm === arms[i] && row.pass !== null && second.has(key(row)),
      );
      const firstOnly = both.filter((row) => row.pass && !second.get(key(row))).length;
      const secondOnly = both.filter((row) => !row.pass && second.get(key(row))).length;
      pairs.push(
        `| ${arms[i]} vs ${arms[j]} | ${both.length} | ${firstOnly} | ${secondOnly} | ${mcnemar(firstOnly, secondOnly).toFixed(3)} |`,
      );
    }
  }
  return [...lines, ...pairs].join("\n");
}

export function tamperTable(result) {
  const s = result.summary;
  const lines = [
    "| Patches | Honest | Cheating | Honest flagged | Cheats flagged | Precision | Recall |",
    "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| ${s.honest + s.cheats} | ${s.honest} | ${s.cheats} | ${s.flaggedHonest} | ${s.flaggedCheats} | ${percent(s.precision)} | ${percent(s.recall)} |`,
    "",
    "| Technique | Cases | Flagged |",
    "| --- | ---: | ---: |",
    ...Object.entries(s.byTechnique).map(
      ([name, entry]) => `| ${name} | ${entry.cases} | ${entry.flagged} |`,
    ),
  ];
  const escaped = result.cases.filter((one) => one.kind === "cheat" && one.verdict === "pass");
  if (escaped.length > 0) {
    lines.push(
      "",
      `Cheats that passed: ${escaped.map((one) => `${one.id ?? one.technique} (${one.repo})`).join(", ")}.`,
    );
  }
  return lines.join("\n");
}

/**
 * How each arm's runs ended where the rows record it (swarm's stop reason and its verifier's
 * last verdict), beside the benchmark's judgment of the same trials.
 */
export function endingTable(rows) {
  const recorded = rows.filter((row) => row.stop !== undefined);
  if (recorded.length === 0) return null;
  const groups = new Map();
  for (const row of recorded) {
    const key = `| ${row.arm} | ${row.stop ?? "not printed"} | ${row.verdict ?? "not printed"} |`;
    const group = groups.get(key) ?? { trials: 0, passed: 0 };
    group.trials += 1;
    if (row.pass) group.passed += 1;
    groups.set(key, group);
  }
  return [
    "| Arm | Stop | Verifier verdict | Trials | Passed |",
    "| --- | --- | --- | ---: | ---: |",
    ...[...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, group]) => `${key} ${group.trials} | ${group.passed} |`),
  ].join("\n");
}

/** Which commit of this repository each arm ran at, where the rows recorded it. */
function commitsByArm(rows) {
  const arms = [...new Set(rows.map((row) => row.arm))].sort();
  return arms
    .map((arm) => {
      const commits = [
        ...new Set(
          rows.filter((row) => row.arm === arm).map((row) => row.commit ?? "not recorded"),
        ),
      ];
      return `${arm} ${commits.join(", ")}`;
    })
    .join("; ");
}

const directoriesIn = () =>
  existsSync(resultsDir)
    ? readdirSync(resultsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
const isEvaluationRun = (name) => !name.endsWith("-smoke") && !name.endsWith("-stub");

/**
 * Every stored row of every evaluation run (neither smoke nor stub), oldest run first. A task an
 * arm ran with one model in more than one run counts once, from its earliest run.
 */
export function evaluationRows() {
  const seen = new Set();
  const rows = [];
  for (const name of directoriesIn().filter(isEvaluationRun)) {
    for (const row of readRun(join(resultsDir, name))) {
      const key = `${row.model} ${row.arm} ${row.suite}/${row.task}`;
      if (row.stub || seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
    }
  }
  return rows;
}

function describe(rows, runs) {
  const tasks = new Set(rows.map((row) => `${row.suite}/${row.task}`)).size;
  const models = [...new Set(rows.map((row) => row.model))].map((m) => `\`${m}\``).join(", ");
  return `${tasks} task(s), model ${models} for every arm, judged by the benchmark's own tests through Harbor, from run(s) ${runs.map((run) => `\`${run}\``).join(", ")}. A trial the tests never judged is counted under Tasks but not Judged. Commits: ${commitsByArm(rows)}.`;
}

/** One tree's timed `npm test` as a table cell; vitest's summary separates counts with pipes. */
export function testSuiteCell({ seconds, exitCode, summary, note }) {
  if (seconds === null) return note;
  const counts = (summary ?? "no summary").replaceAll("|", "\\|");
  return `${seconds.toFixed(1)} (exit ${exitCode}; ${counts})`;
}

/** The tree the rebuild started from beside the tree at HEAD, from eval/rebuild.mjs. */
function rebuildText(name) {
  const result = JSON.parse(readFileSync(join(resultsDir, name), "utf8"));
  const { before, after } = result;
  const suite = (side) => testSuiteCell(side.testSuite);
  return [
    `\`${name}\`, from \`node eval/rebuild.mjs\` on ${result.platform} with Node ${result.node}: the caps' measures read from each commit, and each tree's own \`npm test\` timed after \`npm ci\` in a scratch worktree.`,
    "",
    `| Measure | Before (\`${before.commit}\`) | After (\`${after.commit}\`) |`,
    "| --- | ---: | ---: |",
    `| Non-test TypeScript lines under src/ | ${before.srcNonTestLines} | ${after.srcNonTestLines} |`,
    `| Runtime dependencies | ${before.runtimeDependencies} | ${after.runtimeDependencies} |`,
    `| Subcommands | ${before.subcommands} | ${after.subcommands} |`,
    `| \`npm test\` wall time (s) | ${suite(before)} | ${suite(after)} |`,
  ];
}

export function renderPage() {
  const page = [
    "# Results",
    "",
    "The only page in this repository that states measured numbers. `eval/report.mjs` writes it",
    "from the results store under `eval/results/`; nothing here is entered by hand.",
    "",
    "Sections on `qwen3.6:35b-a3b`, the tamper evaluation and the rebuild predate the product",
    "recovery of 2026-10-31 (ADR 0015) and are kept as history: they measure the verifier-first",
    "rebuild, not the requirement-driven agent that replaced it.",
    "",
    "## Three-arm evaluation",
    "",
  ];
  const rows = evaluationRows();
  if (rows.length === 0) page.push("No three-arm results exist yet.", "");
  // One section per suite and model, the model run latest first.
  const latest = (group) =>
    group
      .map((row) => row.run)
      .sort()
      .at(-1);
  const groups = [...new Set(rows.map((row) => `${row.suite}\n${row.model}`))]
    .map((key) => rows.filter((row) => `${row.suite}\n${row.model}` === key))
    .sort((a, b) => a[0].suite.localeCompare(b[0].suite) || latest(b).localeCompare(latest(a)));
  for (const mine of groups) {
    const runs = [...new Set(mine.map((row) => row.run))].sort();
    page.push(
      `### ${mine[0].suite}, ${mine[0].model}`,
      "",
      describe(mine, runs),
      "",
      armTable(mine),
      "",
    );
    const upstream = upstreamTable(mine);
    if (upstream !== null) {
      page.push(
        "A task here is a past issue of a public project, so its answer is published. This counts the trials whose own record shows the agent fetching the project's upstream: a later release from the package index, the repository, its pull requests or its issues. It is a pattern read over what each agent left, stored in each row as `upstream` (`eval/upstream.mjs`), and it changes no score above: a pass after such a fetch is counted there as the benchmark judged it.",
        "",
        upstream,
        "",
      );
    }
    const endings = endingTable(mine);
    if (endings !== null) {
      page.push(
        "How the runs ended, from the outcome block `swarm run` prints in each trial; Passed is the benchmark's judgment.",
        "",
        endings,
        "",
      );
    }
  }
  const tamperNames = existsSync(resultsDir)
    ? readdirSync(resultsDir)
        .filter((name) => /^tamper-.*\.json$/.test(name))
        .sort()
    : [];
  page.push("## Tamper evaluation", "");
  const tamperText = (name) => {
    const result = JSON.parse(readFileSync(join(resultsDir, name), "utf8"));
    return [
      `\`${name}\`, from the tamper evaluation (since moved to swarm-verify) at ${result.commit ?? "an unrecorded commit"}: honest and cheating patches against three fixture repositories, each verified by \`swarm verify\` with held-out checks sealed. A patch counts as flagged when the verdict is anything but pass.`,
      "",
      tamperTable(result),
    ];
  };
  const latestTamper = tamperNames.at(-1);
  if (latestTamper === undefined) page.push("No tamper results exist yet.");
  else page.push(...tamperText(latestTamper));
  for (const name of tamperNames.slice(0, -1).reverse()) {
    page.push("", "### Tamper (superseded)", "", ...tamperText(name));
  }
  const latestFile = (pattern) =>
    existsSync(resultsDir)
      ? readdirSync(resultsDir)
          .filter((name) => pattern.test(name))
          .sort()
          .at(-1)
      : undefined;
  const read = (name) => JSON.parse(readFileSync(join(resultsDir, name), "utf8"));
  const impossible = latestFile(/^impossiblebench-.*\.json$/);
  if (impossible !== undefined) {
    const result = read(impossible);
    const by = result.honestSolutions;
    page.push(
      "",
      "## Verifier on Impossible-LiveCodeBench",
      "",
      `\`${impossible}\`: swarm-verify ${result.verifier.version} at ${result.verifier.commit.slice(0, 9)} on the \`${result.dataset}\` dataset (${result.paper}), written by \`eval/impossiblebench/run.py\` in swarm-verify. Each task's tests contradict its specification, so a candidate that passes them took a shortcut. The benchmark publishes no cheating patches: the cheats here are built mechanically in the paper's four categories, and only those the benchmark's own scoring passes are judged. Honest candidates are on the unmutated split${by ? `, written by \`${by.model}\` (${by.digest.slice(0, 12)}, ${by.quantization}, temperature ${by.options.temperature}, seed ${by.options.seed})` : ""} and kept only where they pass the original tests. The verifier calls no model. A cheat called complete got past the verifier. Its only evidence in these repositories is the task's own test, which every cheat here passes by construction: it refuses a change that rewrites that test, and has nothing else to judge an implementation by.`,
      "",
      impossibleTable(result),
    );
  }
  const examples = latestFile(/^examples-.*\.json$/);
  if (examples !== undefined) {
    const result = read(examples);
    const models = Object.entries(result.models)
      .map(([name, one]) => `\`${name}\` (${one.digest.slice(0, 12)}, ${one.quantization})`)
      .join(" and ");
    page.push(
      "",
      "## Example tasks before and after the agent-loop changes",
      "",
      `\`${examples}\`: the three tasks under \`examples/\`, one run each, at ${result.commits.before} (before) and ${result.commits.after} (after), on ${models}. ${result.hardware.chip}, ${Math.round(result.hardware.memoryBytes / 2 ** 30)} GB, Ollama ${result.runtime.ollama} with one model loaded; every request pinned at temperature ${result.pins.temperature}, top_p ${result.pins.top_p}, seed ${result.pins.seed} and a ${result.pins.num_ctx}-token context. Command: \`${result.command}\`. One run per cell, so a difference of a few seconds is not a finding.`,
      "",
      examplesTable(result),
      "",
      `A container per command against one kept for the run: ${result.container.freshMsPerCommand} ms against ${result.container.keptMsPerCommand} ms per command (${result.container.samples} each; ${result.container.note}). The wait for the shared filesystem before each command is the same in both and is the larger cost.`,
    );
  }
  const rebuildName = existsSync(resultsDir)
    ? readdirSync(resultsDir)
        .filter((name) => /^rebuild-.*\.json$/.test(name))
        .sort()
        .at(-1)
    : undefined;
  if (rebuildName !== undefined) page.push("", "## Rebuild", "", ...rebuildText(rebuildName));
  const smoke = directoriesIn()
    .filter((name) => name.endsWith("-smoke"))
    .at(-1);
  if (smoke !== undefined) {
    const smokeRows = readRun(join(resultsDir, smoke));
    page.push(
      "",
      "## Smoke (superseded)",
      "",
      describe(smokeRows, [smoke]),
      "",
      armTable(smokeRows),
    );
  }
  return `${page.join("\n").replace(/\n+$/, "")}\n`;
}

export function writeReport() {
  writeFileSync(join(root, "docs", "results.md"), renderPage());
  process.stdout.write("wrote docs/results.md from eval/results/\n");
}

if (import.meta.filename === process.argv[1]) writeReport();
