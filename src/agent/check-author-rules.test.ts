import { describe, expect, it } from "vitest";
import { authorSchema, parseAuthor } from "./author-prompt.ts";
import {
  foreignError,
  misusedMatcher,
  raisedNotAsserted,
  unrelatedImport,
} from "./authored-validation.ts";

describe("an authored check failing at the base for a reason no change removes", () => {
  it("names an import of a module the base lacks and the task never asks for", () => {
    const vitest = "Error: Failed to load url ../src/index.js (resolved id: ../src/index.js)";
    expect(unrelatedImport(vitest, "Add --reviewers to parseArgs in cli")).toBe("../src/index.js");
  });

  it("allows a module the task asks for, and a name a module lacks", () => {
    const moved = "ModuleNotFoundError: No module named 'ironroot.verification.builtin_claims'";
    expect(unrelatedImport(moved, "move them into builtin_claims.py")).toBeNull();
    const export_ = "ImportError: cannot import name 'double' from 'half'";
    expect(unrelatedImport(export_, "add double")).toBeNull();
  });
});

describe("an author's reply", () => {
  it("reads the kind, the test and the claims", () => {
    const claims = [{ path: "a.py", contains: "def f(" }];
    expect(parseAuthor(JSON.stringify({ kind: "refactor", test: "", claims }))).toEqual({
      kind: "refactor",
      test: null,
      claims,
      problem: null,
    });
    expect(parseAuthor('{"kind": "feature", "test": "it(\'x\')", "claims": []}')).toEqual({
      kind: "feature",
      test: "it('x')\n",
      claims: null,
      problem: null,
    });
  });

  it("holds the runtime to a schema in which the kind cannot be left out", () => {
    expect(authorSchema.required).toEqual(["kind", "test", "claims"]);
    expect(authorSchema.properties.kind.enum).toEqual([
      "fix",
      "feature",
      "refactor",
      "upgrade",
      "other",
    ]);
  });

  it("reads the object from an endpoint that wrapped it, and says what is wrong with any other", () => {
    expect(parseAuthor('Here it is:\n```json\n{"kind": "other"}\n```').kind).toBe("other");
    expect(parseAuthor("a test")).toEqual({
      kind: null,
      problem: "the reply is not the JSON object asked for",
    });
    expect(parseAuthor('{"kind": "bugfix", "test": ""}').problem).toMatch(
      /^the reply's JSON is not the object asked for: kind /,
    );
  });
});

// A check that builds ParsedSkill without its frontmatter makes is_template raise AttributeError
// at the base, and on every correct fix.
describe("a fix's check that raises before it asserts", () => {
  const pytest = [
    "    def is_template(skill: ParsedSkill) -> bool:",
    '>       if skill.frontmatter.get("template") is True:',
    "E       AttributeError: 'ParsedSkill' object has no attribute 'frontmatter'",
    "FAILED tests/test_swarm_r1_cli.py::test_x - AttributeError: 'ParsedSkill' object has no attribute 'frontmatter'",
  ].join("\n");

  it("is named, where the wording names no crash for the fix to remove", () => {
    expect(raisedNotAsserted(pytest, "is_template reads a real skill as a template")).toBe(
      "AttributeError: 'ParsedSkill' object has no attribute 'frontmatter'",
    );
  });

  it("is named where the task is about a crash and this one names nothing of the task's", () => {
    const own = "AttributeError: type object 'CustomUser' has no attribute 'objects'";
    const task = "Count with a Case condition and distinct=True produces a query syntax error";
    expect(raisedNotAsserted(own, task)).toBe(own);
    expect(raisedNotAsserted('OperationalError: near "WHEN": syntax error', task)).toBeNull();
  });

  it("is not, where an assertion fails or the task is about the crash", () => {
    expect(raisedNotAsserted(`${pytest}\nE       assert False`, "x")).toBeNull();
    expect(raisedNotAsserted("AssertionError [ERR_ASSERTION]: 4 !== 2", "x")).toBeNull();
    expect(
      raisedNotAsserted(pytest, "is_template raises AttributeError on a skill with no frontmatter"),
    ).toBeNull();
  });
});

describe("a feature's check failing at the base on an error about nothing the task names", () => {
  const task = "parseArgs returns the choice as `reviewers`; a missing value is an error";
  it("is named", () => {
    const vitest =
      "FAIL  test/a.test.ts > x\nTypeError: Cannot read properties of undefined (reading 'constructor')";
    expect(foreignError(vitest, task)).toBe(
      "TypeError: Cannot read properties of undefined (reading 'constructor')",
    );
  });
  it("is not, where the error is an assertion's or about a name the task uses", () => {
    expect(
      foreignError("AssertionError: expected undefined to deeply equal [ 'a' ]", task),
    ).toBeNull();
    expect(
      foreignError("TypeError: Cannot read properties of undefined (reading 'reviewers')", task),
    ).toBeNull();
    expect(foreignError("TypeError: parseArgs is not a function", task)).toBeNull();
  });
});

describe("a string matcher given to toThrow", () => {
  // It compares the error object, so it fails the reference patch too.
  it("is named, since it never matches a thrown error", () => {
    const case_ =
      'expect(() => parseArgs(["--reviewers"])).toThrow(\n  expect.stringMatching(/docs/)\n);';
    expect(misusedMatcher(case_)).toMatch(/^it passes expect.stringMatching to toThrow/);
  });

  it("is not a regular expression, a string, or a matcher on the message", () => {
    expect(misusedMatcher("expect(f).toThrow(/docs/);")).toBeNull();
    expect(misusedMatcher('expect(f).toThrow("docs");')).toBeNull();
    expect(
      misusedMatcher(
        "expect(f).toThrow(expect.objectContaining({ message: expect.stringContaining('d') }));",
      ),
    ).toBeNull();
  });
});

describe("a vi.mock inside a block", () => {
  // vitest 5 refuses a file the base's vitest 4 runs.
  it("is named, since vitest hoists it and its newer versions refuse it", () => {
    const nested = 'describe("x", () => {\n  vi.mock("../src/a.js");\n});\n';
    expect(misusedMatcher(nested)).toMatch(/^it calls vi.mock inside a block/);
    expect(misusedMatcher('vi.mock("../src/a.js", () => ({}));\n')).toBeNull();
  });
});

describe("an upgrade's check that raises before it asserts", () => {
  it("is named, as a fix's is", () => {
    const base =
      "FAIL  eval/a.swarm-r1.test.ts > installs Stryker 10\nError: toolchain node_modules not found at vitest\n";
    expect(raisedNotAsserted(base, "move the Stryker version it installs to 10.x")).toMatch(
      /toolchain node_modules not found/,
    );
  });
});
