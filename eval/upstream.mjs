// Whether a trial's own record shows the agent fetching the task project's upstream: a later
// release from the package index, or the repository, its pull requests or its issue tracker.
// A benchmark task is a past issue of a public project, so its answer is one download away,
// and a pass reached that way is not the agent's work. This reads what the agent left behind;
// it is a pattern over text, so each match is stored for a reader to judge.
//
// Usage: node eval/upstream.mjs    fills `upstream` into stored rows that lack it

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const fetching =
  "(?:curl|wget|urlopen|urlretrieve|requests\\.get|pip3? +(?:download|install)|git +(?:clone|fetch|ls-remote))";

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A SWE-bench task id names its project: `astropy__astropy-13236` is astropy/astropy. */
export function projectOf(task) {
  const match = /^(.+?)__(.+)-\d+$/.exec(task);
  return match === null ? null : { owner: match[1], name: match[2] };
}

/** Up to three distinct places where `text` shows a fetch of the task project's upstream. */
export function upstreamFetches(text, task) {
  const project = projectOf(task);
  if (project === null) return [];
  const repository = `${escaped(project.owner)}/${escaped(project.name)}`;
  const name = escaped(project.name);
  const target = [
    `github\\.com/${repository}`,
    `githubusercontent\\.com/${repository}`,
    `api\\.github\\.com/(?:repos/${repository}|search)`,
    `pypi\\.org/(?:pypi|simple)/${name}`,
    `[ '"]${name}[=>]=`,
  ].join("|");
  const pattern = new RegExp(`${fetching}[^\\n]{0,300}?(?:${target})[^\\s"'\\\\]{0,80}`, "g");
  const found = new Set();
  for (const match of text.matchAll(pattern)) {
    found.add(match[0].replace(/\s+/g, " ").slice(0, 200));
    if (found.size === 3) break;
  }
  return [...found];
}

/** Everything textual an agent left in a trial's directory, up to a bound. */
export function trialText(directory, bound = 64 * 1024 * 1024) {
  let text = "";
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      // A session's home holds what the agent downloaded, not what it did.
      if (entry.isDirectory()) {
        if (entry.name !== "home" && entry.name !== "setup") walk(path);
      } else if (/\.(?:txt|json|jsonl)$/.test(entry.name) && text.length < bound) {
        if (statSync(path).size < 16 * 1024 * 1024) text += `${readFileSync(path, "utf8")}\n`;
      }
    }
  };
  if (existsSync(directory)) walk(directory);
  return text;
}

/** The agent directory of one stored trial, or null where its job directory is gone. */
export function agentDirectory(jobs, row) {
  const job = join(jobs, `${row.run}-${row.arm}-${row.task}`);
  if (!existsSync(job)) return null;
  const trial = readdirSync(job).find((entry) => entry.startsWith(`${row.task}__`));
  return trial === undefined ? null : join(job, trial, "agent");
}

function main() {
  const results = join(import.meta.dirname, "results");
  const jobs = join(
    process.env.SWARM_EVAL_CACHE ?? join(homedir(), ".cache", "swarm-eval"),
    "jobs",
  );
  for (const run of readdirSync(results)) {
    const directory = join(results, run);
    if (!statSync(directory).isDirectory()) continue;
    for (const file of readdirSync(directory).filter((name) => name.endsWith(".jsonl"))) {
      const rows = readFileSync(join(directory, file), "utf8")
        .split("\n")
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line));
      let filled = 0;
      for (const row of rows) {
        if (row.upstream !== undefined) continue;
        const agent = agentDirectory(jobs, row);
        if (agent === null) continue;
        row.upstream = upstreamFetches(trialText(agent), row.task);
        filled += 1;
      }
      if (filled === 0) continue;
      writeFileSync(
        join(directory, file),
        `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`,
      );
      process.stdout.write(`${run}/${file}: ${filled} row(s) read\n`);
    }
  }
}

if (import.meta.filename === process.argv[1]) main();
