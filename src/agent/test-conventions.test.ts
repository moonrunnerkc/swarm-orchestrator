import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { coverageAddopts, runnerOf, taskIdentifiers, testConventions } from "./test-conventions.ts";

async function repository(files: Readonly<Record<string, string>>): Promise<string> {
  const repo = await mkdtemp(join(tmpdir(), "conventions-"));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    await writeFile(join(repo, path), text);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  git("init", "-q");
  git("add", "-A");
  return repo;
}

// An author shown a test that imports nothing the task names imports a module the repository
// does not have, such as ../src/index.js.
const reviewers =
  "parseArgs returns the choice as `reviewers`. orchestrate takes the same list; main passes it.";

describe("a repository's test conventions", () => {
  it("models the authored check on the test that imports what the task names, and says where those are defined", async () => {
    const repo = await repository({
      "package.json": JSON.stringify({ scripts: { test: "vitest run" } }),
      "src/cli.ts":
        "export function parseArgs(argv: string[]) {}\nexport async function main() {}\n",
      "src/orchestrate.ts": "export async function orchestrate() {}\n",
      "src/paths.ts": "export const reviewers = [];\n",
      "test/paths.test.ts": 'import { reviewers } from "../src/paths.js";\n',
      "test/cli.test.ts": 'import { parseArgs } from "../src/cli.js";\nparseArgs([]);\n',
    });
    const found = await testConventions(repo, reviewers);
    expect(found?.runner).toBe("vitest");
    expect(found?.example.path).toBe("test/cli.test.ts");
    expect(found?.pathFor("R1")).toBe("test/cli.swarm-r1.test.ts");
    expect(found?.commandFor("test/cli.swarm-r1.test.ts")).toBe(
      "npx vitest run test/cli.swarm-r1.test.ts",
    );
    expect(found?.definitions.map((one) => `${one.name} ${one.path}:${one.line}`)).toEqual([
      "parseArgs src/cli.ts:1",
      "reviewers src/paths.ts:1",
      "main src/cli.ts:2",
      "orchestrate src/orchestrate.ts:1",
    ]);
  });

  it("runs a pytest file without the project's coverage threshold, from the worktree's interpreter", async () => {
    const repo = await repository({
      "pyproject.toml": '[tool.pytest.ini_options]\naddopts = "--cov=pkg --cov-fail-under=30"\n',
      "src/pkg/core.py": "def _falsify():\n    pass\n",
      "tests/test_core.py": "from pkg.core import _falsify\n",
    });
    const found = await testConventions(repo, "move _falsify out of core.py");
    expect(found?.pathFor("R1")).toBe("tests/test_swarm_r1_core.py");
    expect(found?.commandFor("tests/test_swarm_r1_core.py")).toBe(
      "PYTHONDONTWRITEBYTECODE=1 python3 -m pytest -q -p no:cacheprovider --no-cov tests/test_swarm_r1_core.py",
    );
  });

  it("runs a project's own unittest script by dotted module, the checkout first on the path", async () => {
    const files = {
      "tests/runtests.py": "import unittest\n",
      "pkg/db.py": "class Query:\n    pass\n",
      "tests/queries/test_query.py": "from pkg.db import Query\n",
    };
    const found = await testConventions(await repository(files), "fix Query ordering");
    expect(found?.runner).toBe("unittest");
    expect(found?.pathFor("R1")).toBe("tests/queries/test_swarm_r1_query.py");
    expect(found?.commandFor("tests/queries/test_swarm_r1_query.py")).toBe(
      "PYTHONPATH=. python3 tests/runtests.py queries.test_swarm_r1_query",
    );
    expect(found?.commandFor("tests/a/test_b.py tests/test_c.py")).toBe(
      "PYTHONPATH=. python3 tests/runtests.py a.test_b test_c",
    );
    // A runtests.py that hands its arguments to pytest is pytest.
    const wrapped = { ...files, "tests/runtests.py": "import pytest\n" };
    expect((await testConventions(await repository(wrapped), "fix Query"))?.runner).toBe("pytest");
  });

  // Names alone chose the test that listed the most of them, in a package the task never
  // touches, and a check laid there can fail to load for reasons that are not the task's.
  it("lays the check beside the class the task names, not beside the test that lists most of its words", async () => {
    const repo = await repository({
      "pkg/units/quantity.py": "class Quantity:\n    pass\n",
      "pkg/units/tests/test_quantity.py": "from pkg import units as u\n",
      "pkg/io/tests/test_ecsv.py":
        "names = ['float16', 'float32', 'float64', 'dtype', 'Quantity']\n",
    });
    const task = "`Quantity` made from `float16` is upgraded to `float64`: keep its `dtype`.";
    const conventions = await testConventions(repo, task);
    expect(conventions?.pathFor("R1")).toBe("pkg/units/tests/test_swarm_r1_quantity.py");
  });

  it("reads the runner from the declared checks before the manifest", async () => {
    expect(runnerOf("node --test")).toBe("node");
    expect(runnerOf("npx vitest run")).toBe("vitest");
    expect(runnerOf("python3 -m pytest -q")).toBe("pytest");
    expect(runnerOf("npm run build")).toBeNull();
  });

  it("takes code names from the wording and leaves flags and values", () => {
    expect(
      taskIdentifiers("Add --reviewers (tech-debt, docs) to `parseArgs`; keep _BUILTIN_CLAIMS"),
    ).toEqual(["parseArgs", "_BUILTIN_CLAIMS"]);
  });
});

describe("coverage in pytest's addopts", () => {
  // One option a line: unread, a check of one file runs under the threshold.
  it("is read from a list over several lines, as from one line", () => {
    const listed =
      '[tool.pytest.ini_options]\naddopts = [\n    "-v",\n    "--cov=src/ironroot",\n    "--cov-fail-under=30",\n]\n';
    expect(coverageAddopts(listed)).toBe(true);
    expect(coverageAddopts('addopts = "-q --cov=src"\n')).toBe(true);
    expect(coverageAddopts('addopts = ["-v"]\n[tool.coverage.report]\nfail_under = 30\n')).toBe(
      false,
    );
  });
});
