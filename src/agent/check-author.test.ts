import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requirementSchema } from "swarm-verify";
import { describe, expect, it } from "vitest";
import { createSessionId, openEvidenceSession } from "../evidence/session.ts";
import { createChokepoint } from "../tools/chokepoint.ts";
import { hostExecutor } from "../tools/executor.ts";
import { createPolicyGuard, defaultShellAllowlist } from "../tools/policy-guard.ts";
import { ownUndefinedName, plainOutput } from "./authored-validation.ts";
import { authorChecks } from "./check-author.ts";
import { testConventions } from "./test-conventions.ts";
import { authorReply, authorTest, halfTest, scripted } from "./test-doubles.ts";

/** A node:test repository with half(n) broken, as the run's worktree is before the first edit. */
async function base() {
  const root = await mkdtemp(join(tmpdir(), "author-"));
  const repo = join(root, "repo");
  await mkdir(join(repo, "test"), { recursive: true });
  await writeFile(join(repo, "swarm.toml"), '[checks]\ntest = "node --test"\n');
  await writeFile(join(repo, "half.mjs"), "export const half = (n) => n;\n");
  await writeFile(join(repo, "test", "half.test.mjs"), halfTest());
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("-c", "user.email=t@e", "-c", "user.name=t", "commit", "-qm", "base");
  const home = join(root, "home");
  await mkdir(join(home, "sessions"), { recursive: true });
  const evidence = await openEvidenceSession({
    root: join(home, "sessions"),
    sessionId: createSessionId(Date.now()),
    now: Date.now,
  });
  const guard = createPolicyGuard({
    workspaceRoot: repo,
    homeDir: root,
    shellAllowlist: defaultShellAllowlist,
    deniedRoots: [home],
    childHomeDir: join(root, "child"),
  });
  const chokepoint = createChokepoint({
    guard,
    executor: hostExecutor(guard.workspaceRoot, guard.childEnvironment.variables),
    evidence,
    approval: "auto",
    confirm: null,
    timeoutMs: 60_000,
  });
  return { repo, evidence, chokepoint };
}

const task = "Make half(n) return n / 2.";
const requirement = requirementSchema.parse({
  id: "R1",
  text: task,
  source: "user",
  kind: "other",
});
const passing = `import { test } from "node:test";\ntest("always", () => {});\n`;

describe("the check author", () => {
  it("rejects a test that passes at the base and takes the second attempt that fails there", async () => {
    const { repo, evidence, chokepoint } = await base();
    const model = scripted([], {
      author: [authorTest("fix", passing), authorTest("fix", halfTest("half(4) is 2"))],
    });
    const authored = await authorChecks({
      model,
      chokepoint,
      evidence,
      workspace: repo,
      requirement,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.attempts).toEqual([
      ["it passes at the base, so it cannot tell the change apart"],
      [],
    ]);
    expect(authored).toMatchObject({ kind: "fix", failure: null });
    expect(authored.test?.path).toBe("test/half.swarm-r1.test.mjs");
    expect(model.authorSeen[1]?.at(-1)?.content).toContain("The harness rejected that");
    // Laid in for its run and taken out again: the coding model never finds it in the tree.
    expect(await readdir(join(repo, "test"))).toEqual(["half.test.mjs"]);
  });

  it("names why no check survives its attempts, the last of them sampled where the refusal repeats", async () => {
    const { repo, evidence, chokepoint } = await base();
    const model = scripted([], { author: ["I would test it."] });
    const sampled: (boolean | undefined)[] = [];
    const authored = await authorChecks({
      model: {
        ...model,
        complete: (messages, turn) => {
          sampled.push(turn.sampled);
          return model.complete(messages, turn);
        },
      },
      chokepoint,
      evidence,
      workspace: repo,
      requirement,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.test).toBeNull();
    // At temperature 0 the same refusal is answered the same, so the third reply is sampled.
    expect(authored.failure).toMatch(
      /3 attempts were rejected: the reply is not the JSON object asked for/,
    );
    expect(sampled).toEqual([undefined, undefined, true]);
  });

  it("tries a third time only where the second was refused for a new reason", async () => {
    const { repo, evidence, chokepoint } = await base();
    const model = scripted([], {
      author: [
        "I would test it.",
        authorTest("fix", passing),
        authorTest("fix", halfTest("half(4) is 2")),
      ],
    });
    const authored = await authorChecks({
      model,
      chokepoint,
      evidence,
      workspace: repo,
      requirement,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.attempts).toHaveLength(3);
    expect(authored).toMatchObject({ kind: "fix", failure: null });
  });

  it("keeps an upgrade's behavior test beside its version constraints", async () => {
    // An upgrade can move the versions and leave the code the wording asks to change with them
    // as it was; checking the constraints alone misses that.
    const { repo, evidence, chokepoint } = await base();
    const upgrade = requirementSchema.parse({
      ...requirement,
      kind: "upgrade",
      versions: [{ name: "vitest", ecosystem: "npm", range: "^5", wording: "vitest to ^5" }],
    });
    const authored = await authorChecks({
      model: scripted([], { author: [authorTest("upgrade", halfTest("half(4) is 2"))] }),
      chokepoint,
      evidence,
      workspace: repo,
      requirement: upgrade,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored).toMatchObject({ kind: "upgrade", failure: null, behaviorAsked: true });
    expect(authored.test?.path).toBe("test/half.swarm-r1.test.mjs");
  });

  it("says an upgrade asks for a code change where every test it wrote was refused", async () => {
    const { repo, evidence, chokepoint } = await base();
    const upgrade = requirementSchema.parse({
      ...requirement,
      kind: "upgrade",
      versions: [{ name: "vitest", ecosystem: "npm", range: "^5", wording: "vitest to ^5" }],
    });
    const authored = await authorChecks({
      model: scripted([], { author: [authorTest("upgrade", passing)] }),
      chokepoint,
      evidence,
      workspace: repo,
      requirement: upgrade,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.test).toBeNull();
    expect(authored.behaviorAsked).toBe(true);
  });

  it("keeps only the refactor claims that fail at the base", async () => {
    const { repo, evidence, chokepoint } = await base();
    const claims = [
      { path: "lib/half.mjs", contains: "export const half" },
      { path: "half.mjs", contains: "export const half" },
    ];
    const authored = await authorChecks({
      model: scripted([], {
        author: [authorReply("refactor", "", claims)],
      }),
      chokepoint,
      evidence,
      workspace: repo,
      requirement,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.structure).toEqual([
      { path: "lib/half.mjs", contains: "export const half", authority: "independently-generated" },
    ]);
  });
});

describe("a refactor claim about a file the base lacks", () => {
  it("is rejected where it lies under a top-level directory the repository does not have", async () => {
    const { repo, evidence, chokepoint } = await base();
    await mkdir(join(repo, "src", "tracemantle"), { recursive: true });
    const claims = [{ path: "tracemantle/history/history_io.py", symbol: "load_ledger" }];
    const authored = await authorChecks({
      model: scripted([], {
        author: [authorReply("refactor", "", claims)],
      }),
      chokepoint,
      evidence,
      workspace: repo,
      requirement,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.structure).toEqual([]);
    expect(authored.attempts[0]).toEqual([
      "tracemantle/history/history_io.py is under tracemantle/, which the repository does not have; its tracemantle package is at src/tracemantle/",
    ]);
  });
});

// A check that calls beforeEach without importing it fails at the base and on every tree after,
// so no change can satisfy R1.
describe("a check that uses a name it never defines or imports", () => {
  // Vitest colours its output: read raw, the name sits between the escapes and is missed, and
  // the check is accepted.
  it("is read through vitest's colours, as the run recorded them", () => {
    const recorded =
      "-main.swarm-r1.test.ts ]\u001b[22m\n\u001b[31m\u001b[1mReferenceError\u001b[22m: beforeEach is not defined\u001b[39m\n";
    expect(ownUndefinedName(recorded, "x")).toBeNull();
    expect(ownUndefinedName(plainOutput(recorded), "x")).toBe("beforeEach");
  });

  it("is caught in a runner's output at the base", async () => {
    const { repo, evidence, chokepoint } = await base();
    const coloured =
      'import { test } from "node:test";\nbeforeEach(() => {});\ntest("x", () => {});\n';
    const authored = await authorChecks({
      model: scripted([], { author: [authorTest("feature", coloured)] }),
      chokepoint,
      evidence,
      workspace: repo,
      requirement,
      conventions: await testConventions(repo, task),
      turnTokens: 1000,
    });
    expect(authored.attempts[0]?.[0]).toMatch(
      /^it uses beforeEach, which it neither defines nor imports/,
    );
  });

  it("is named, unless the task names it", () => {
    const vitest =
      "FAIL  test/cli-main.swarm-r1.test.ts\nReferenceError: beforeEach is not defined";
    expect(ownUndefinedName(vitest, "Add --reviewers to parseArgs")).toBe("beforeEach");
    expect(ownUndefinedName("NameError: name 'pytest' is not defined", "fix it")).toBe("pytest");
    expect(
      ownUndefinedName("ReferenceError: reviewers is not defined", "parseArgs returns `reviewers`"),
    ).toBeNull();
  });
});

// toThrow given a predicate, which vitest does not take, raises a TypeError in the assertion
// itself, at the base and on the reference patch alike.
