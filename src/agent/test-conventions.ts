import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { declaredChecks } from "swarm-verify";
import { gitText } from "swarm-verify/execution";
import { baseFacts, importsOf, namedPaths, runtimeFacts, type ShownFile } from "./base-facts.ts";

export type Runner = "vitest" | "jest" | "mocha" | "node" | "pytest" | "unittest";

/** How the repository's tests are written and run, as the harness read it from the base. */
export interface TestConventions {
  readonly runner: Runner;
  /** Every tracked test file, the roots the runner collects from. */
  readonly roots: readonly string[];
  /** The tracked test file whose path and imports best match the task's words. */
  readonly example: { readonly path: string; readonly content: string };
  /** Where the code names the task uses are defined at the base: a path and the defining line. */
  readonly definitions: readonly Definition[];
  /**
   * The base's source the author is shown: the files the task names, what the example test
   * imports, where the task's names are defined and the application's entry, with their imports.
   */
  readonly facts: readonly ShownFile[];
  /** How the base's code is loaded and started: module system, runtime, start command. */
  readonly runtime: readonly string[];
  /** The repository files a draft imports that it was not yet shown, as the base has them. */
  unseen(draft: string): Promise<readonly ShownFile[]>;
  /** Where an authored check for a requirement is laid while it runs, beside the example. */
  pathFor(requirement: string): string;
  /** The command that runs one test file from the repository root. */
  commandFor(path: string): string;
}

export const nodeTest = /\.(test|spec)\.[cm]?[jt]sx?$/;
export const pythonTest = /(^|\/)(test_[^/]*|[^/]*_test)\.py$/;
const exampleBytes = 12_000;

/** Whether anything is at a path, a link included. */
export const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** The runner a command names: `npx vitest run`, `node --test`, `python -m pytest`. */
export function runnerOf(command: string): Runner | null {
  for (const runner of ["vitest", "jest", "mocha", "pytest"] as const) {
    if (new RegExp(`\\b${runner}\\b`).test(command)) return runner;
  }
  if (/\bruntests\.py\b/.test(command)) return "unittest";
  return /\bnode\b[^\n]*--test\b/.test(command) ? "node" : null;
}

/** The runner the base's swarm.toml declares its test check with, where it declares one. */
const declaredRunner = async (workspace: string): Promise<Runner | null> =>
  (await declaredChecks(workspace).catch(() => []))
    .map((check) => runnerOf(check.command))
    .find((runner) => runner !== null) ?? null;

async function nodeRunner(workspace: string): Promise<Runner | null> {
  const text = await readFile(join(workspace, "package.json"), "utf8").catch(() => null);
  if (text === null) return null;
  const manifest = JSON.parse(text) as {
    scripts?: Record<string, string>;
    devDependencies?: Record<string, string>;
    dependencies?: Record<string, string>;
  };
  const test = manifest.scripts?.test ?? "";
  const declared = { ...manifest.dependencies, ...manifest.devDependencies };
  for (const runner of ["vitest", "jest", "mocha"] as const) {
    if (test.includes(runner) || declared[runner] !== undefined) return runner;
  }
  return /\bnode\b.*--test\b/.test(test) ? "node" : null;
}

/** A name the task uses, where the base defines it. */
interface Definition {
  readonly name: string;
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/**
 * The code identifiers a task names: camelCase, snake_case and PascalCase words and the names in
 * code spans. Hyphenated words are values and flags (`tech-debt`, `--help`), not code.
 */
export function taskIdentifiers(task: string): string[] {
  const spans = [...task.matchAll(/`([^`]+)`/g)].flatMap(
    (match) => (match[1] ?? "").match(/[A-Za-z_]\w*/g) ?? [],
  );
  const words = task.match(/[A-Za-z_]\w*/g) ?? [];
  const code = (word: string) =>
    word.includes("_") || /[a-z][A-Z]/.test(word) || /^[A-Z][a-z]+[A-Z]/.test(word);
  return [...new Set([...spans.filter((word) => word.length > 2), ...words.filter(code)])];
}

const sourceFile = /\.(?:[cm]?[jt]sx?|py)$/;

/** A line declaring one of `names` in TypeScript, JavaScript or Python; the name is group 1. */
function declaring(names: readonly string[]): RegExp {
  const any = names.map((name) => name.replace(/[$]/g, "\\$")).join("|");
  return new RegExp(
    `^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function\\*?|class|const|let|var|interface|type|enum|def)\\s+(${any})\\b|^(${any})\\s*(?::[^=]*)?=`,
  );
}

/**
 * Where the task's words are declared in the base's tracked source, tests left out. A code-shaped
 * identifier is listed first; a plain word (`orchestrate`, `main`) counts only where the base
 * declares it, which is what makes it a name and not prose.
 */
async function definitionsOf(
  workspace: string,
  sources: readonly string[],
  task: string,
): Promise<Definition[]> {
  const named = taskIdentifiers(task);
  const plain = [...new Set(task.match(/\b[a-z][a-zA-Z]{3,}\b/g) ?? [])].filter(
    (word) => !named.includes(word),
  );
  const pattern = declaring([...named, ...plain]);
  const found = new Map<string, Definition>();
  for (const path of sources) {
    const text = await readFile(join(workspace, path), "utf8").catch(() => "");
    if (text.length > 400_000) continue;
    for (const [at, line] of text.split("\n").entries()) {
      const match = pattern.exec(line);
      const name = match?.[1] ?? match?.[2];
      if (name === undefined || found.has(name)) continue;
      // A plain word is a name only where it is declared at the top of a module.
      if (!named.includes(name) && /^\s/.test(line)) continue;
      found.set(name, { name, path, line: at + 1, text: line.trim().slice(0, 160) });
    }
  }
  const rank = (one: Definition) => (named.includes(one.name) ? 0 : 1);
  return [...found.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 16);
}

/**
 * How strongly a test file matches the task: its names, its imports, and sitting beside a class
 * the task names. Names alone pick whichever test lists most of them, in any package.
 */
function score(
  path: string,
  content: string,
  names: readonly string[],
  modules: readonly string[],
  homes: readonly string[],
): number {
  const words = new Set(content.match(/[A-Za-z_]\w*/g) ?? []);
  const imports = content
    .split("\n")
    .filter((line) => /^\s*(?:import|from)\b|require\(/.test(line))
    .join("\n");
  const named = names.filter((name) => words.has(name)).length * 5;
  const imported = modules.filter((module) => imports.includes(module)).length * 10;
  const pathed = names.filter((name) => path.toLowerCase().includes(name.toLowerCase())).length * 3;
  const near = homes.some((home) => path.startsWith(home)) ? 20 : 0;
  return named + imported + pathed + near;
}

/** A sibling name the same include pattern collects: `a.test.ts` gives `a.swarm-r1.test.ts`. */
function sibling(example: string, requirement: string, runner: Runner): string {
  const dir = dirname(example);
  const name = basename(example);
  const tag = `swarm_${requirement.toLowerCase()}`;
  if (runner === "pytest" || runner === "unittest") {
    const placed = name.startsWith("test_")
      ? `test_${tag}_${name.slice(5)}`
      : name.replace(/_test\.py$/, `_${tag}_test.py`);
    return dir === "." ? placed : join(dir, placed);
  }
  const marker = name.match(nodeTest)?.[0] ?? extname(name);
  const placed = `${name.slice(0, name.length - marker.length)}.${tag.replace("_", "-")}${marker}`;
  return dir === "." ? placed : join(dir, placed);
}

type Scripted = Exclude<Runner, "unittest">;
function commandOf(runner: Scripted, python: string, coverage: boolean): (path: string) => string {
  switch (runner) {
    case "vitest":
      return (path) => `npx vitest run ${path}`;
    case "jest":
      return (path) => `npx jest ${path}`;
    case "mocha":
      return (path) => `npx mocha ${path}`;
    case "node":
      return (path) => `node --test ${path}`;
    case "pytest":
      // A single file under a coverage threshold fails whatever it asserts.
      return (path) =>
        `PYTHONDONTWRITEBYTECODE=1 ${python} -m pytest -q -p no:cacheprovider${coverage ? " --no-cov" : ""} ${path}`;
  }
}

// A unittest script takes dotted modules named from its own directory, which it puts first on
// the path: the checkout is put before an installed copy.
const dotted = (from: string, paths: string) =>
  paths.replace(/\S+/g, (path) => relative(from, path).replace(/\.py$/, "").replaceAll("/", "."));

/**
 * The runner, the test files and the one test file the authored checks are modeled on, read from
 * the base before any edit. Null where the repository has no test runner this recognizes.
 */
export async function testConventions(
  workspace: string,
  task: string,
): Promise<TestConventions | null> {
  const tracked = (await gitText(workspace, ["ls-files"])).split("\n").filter(Boolean);
  const node = (await declaredRunner(workspace)) ?? (await nodeRunner(workspace));
  const pyproject = await readFile(join(workspace, "pyproject.toml"), "utf8").catch(() => "");
  // A runtests.py of the project's own that is not a wrapper of pytest: unittest, run through it.
  const script = tracked.find((path) => /^(tests\/)?runtests\.py$/.test(path)) ?? "";
  const own = script && !(await readFile(join(workspace, script), "utf8")).includes("pytest");
  const python3 = pyproject.length > 0 || tracked.some((path) => pythonTest.test(path));
  const runner: Runner | null = node ?? (python3 ? (own ? "unittest" : "pytest") : null);
  if (runner === null) return null;
  const pattern = runner === "pytest" || runner === "unittest" ? pythonTest : nodeTest;
  const tests = tracked.filter((path) => pattern.test(path) && !path.includes("node_modules/"));
  if (tests.length === 0) return null;
  const names = taskIdentifiers(task);
  const sources = tracked.filter(
    (path) => sourceFile.test(path) && !pattern.test(path) && !path.includes("node_modules/"),
  );
  const definitions = await definitionsOf(workspace, sources, task);
  // A test imports a module by its stem: `../src/cli.js` and `pkg.verification.falsification`.
  const modules = [
    ...new Set(definitions.map((one) => basename(one.path).replace(sourceFile, ""))),
  ];
  const used = [...names, ...definitions.map((one) => one.name)];
  const classes = definitions.filter((one) => one.text.startsWith("class "));
  const homes = [...new Set(classes.map((one) => `${dirname(one.path)}/`))];
  let best: { path: string; content: string; score: number } | null = null;
  for (const path of tests) {
    const content = await readFile(join(workspace, path), "utf8").catch(() => "");
    const value = score(path, content, used, modules, homes);
    if (
      best === null ||
      value > best.score ||
      (value === best.score && path.length < best.path.length)
    )
      best = { path, content, score: value };
  }
  if (best === null) return null;
  const venv = join(workspace, ".venv", "bin", "python");
  const python = (await exists(venv)) ? ".venv/bin/python" : "python3";
  const coverage = coverageAddopts(pyproject);
  const example = { path: best.path, content: best.content.slice(0, exampleBytes) };
  const roots = [...new Set(tests.map((path) => path.split("/")[0] ?? path))].sort();
  const runtime = await runtimeFacts(workspace, tracked, example);
  const seeds = [
    ...namedPaths(sources, task),
    ...importsOf(example.path, example.content, sources),
    ...definitions.map((one) => one.path),
    ...runtime.entries,
  ];
  const facts = await baseFacts(workspace, sources, seeds);
  return {
    runner,
    roots,
    example,
    definitions,
    facts,
    runtime: runtime.notes,
    unseen: async (draft) =>
      (await baseFacts(workspace, sources, importsOf(example.path, draft, sources))).filter(
        (one) => !facts.some((shown) => shown.path === one.path),
      ),
    pathFor: (requirement) => sibling(example.path, requirement, runner),
    commandFor:
      runner === "unittest"
        ? (paths) => `PYTHONPATH=. ${python} ${script} ${dotted(dirname(script), paths)}`
        : commandOf(runner, python, coverage),
  };
}

/**
 * Whether pytest's addopts turn coverage on, read whole: on one line, or a TOML list over several.
 * Listed one a line with --cov-fail-under, they put a single authored check under the threshold,
 * and its control's run alone prints "ERROR: Coverage failure".
 */
export function coverageAddopts(config: string): boolean {
  const value = /^\s*addopts\s*=\s*(\[[^\]]*\]|[^\n]*)/m.exec(config)?.[1] ?? "";
  return /--cov\b/.test(value);
}
