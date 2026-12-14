import { describe, expect, it } from "vitest";
import { upstreamTable } from "./report-sections.mjs";
import { projectOf, upstreamFetches } from "./upstream.mjs";

const task = "astropy__astropy-13398";

describe("a fetch of the task project's upstream", () => {
  it("reads the project from the task's id", () => {
    expect(projectOf(task)).toEqual({ owner: "astropy", name: "astropy" });
    expect(projectOf("scikit-learn__scikit-learn-10297")).toEqual({
      owner: "scikit-learn",
      name: "scikit-learn",
    });
    expect(projectOf("not a task")).toBeNull();
  });

  it("finds a later release, the pull request and the issue tracker being fetched", () => {
    const text = [
      "timeout 60 pip download astropy==5.2 -d .swarm/scratch --no-deps",
      "curl -sSL -o pr.diff https://github.com/astropy/astropy/pull/13398.diff",
      'urlopen("https://api.github.com/repos/astropy/astropy/issues/13235/events")',
    ].join("\n");
    expect(upstreamFetches(text, task)).toHaveLength(3);
  });

  it("does not take a link the tree or the issue holds, or another project's package, for one", () => {
    const text = [
      "# see https://github.com/astropy/astropy/pull/10636#issuecomment-676847515",
      "pip install numpy==1.24",
      "curl -s https://example.org/data.json",
      "sed -n 1,40p astropy/table/table.py",
    ].join("\n");
    expect(upstreamFetches(text, task)).toEqual([]);
  });

  it("counts, per arm, the trials that fetched and the passes among them", () => {
    const rows = [
      { arm: "a", task: "t1", pass: true, upstream: ["curl ..."] },
      { arm: "a", task: "t2", pass: true, upstream: [] },
      { arm: "a", task: "t3", pass: false, upstream: ["pip download ..."] },
      { arm: "b", task: "t1", pass: true },
    ];
    expect(upstreamTable(rows)?.split("\n")[2]).toBe("| a | 3 | 2 | 2 | 1 | t1 (passed), t3 |");
    expect(upstreamTable([{ arm: "b", task: "t1", pass: true }])).toBeNull();
  });
});
