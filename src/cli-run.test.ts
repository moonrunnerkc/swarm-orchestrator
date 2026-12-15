import { execFileSync, spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startStubModel } from "../eval/stub-model.mjs";

const cli = resolve(import.meta.dirname, "cli.ts");
const signingKey = generateKeyPairSync("ed25519")
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();

let root = "";
let repo = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "cli-run-"));
  repo = join(root, "repo");
  await mkdir(join(repo, "test"), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  await writeFile(join(repo, "swarm.toml"), '[checks]\ntest = "node --test"\n');
  await writeFile(join(repo, "half.mjs"), "export const half = (n) => n;\n");
  await writeFile(
    join(repo, "test", "half.test.mjs"),
    'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { half } from "../half.mjs";\ntest("half", () => assert.equal(half(4), 2));\n',
  );
  git("add", "-A");
  git("commit", "-qm", "base");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** `swarm run` as a child, so the stub endpoint in this process can answer it. */
function swarmRun(endpoint: string, extra: readonly string[] = []) {
  return started(endpoint, extra).done;
}

function started(endpoint: string, extra: readonly string[] = []) {
  const args = [cli, "run", "Make half(n) return n / 2."];
  // The host, said by name: these tests are about the loop and its endpoint, not isolation.
  args.push("--endpoint", endpoint, "--model", "stub", "--approve", "auto", "--host", ...extra);
  const child = spawn(process.execPath, args, {
    cwd: repo,
    env: { ...process.env, SWARM_HOME: join(root, "home"), SWARM_SIGNING_KEY: signingKey },
  });
  let stdout = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.resume();
  const done = new Promise<{ code: number | null; stdout: string }>((settle) =>
    child.on("close", (code) => settle({ code, stdout })),
  );
  return { child, done };
}

describe("swarm run against the stub endpoint", () => {
  it("sends the per-turn cap as max_tokens on every turn", async () => {
    const stub = await startStubModel();
    const ran = await swarmRun(`http://127.0.0.1:${stub.port}/v1`, [
      "--max-steps",
      "2",
      "--turn-tokens",
      "512",
    ]);
    await stub.close();
    expect(ran.stdout).toContain("stop         step-budget");
    // The check author's three attempts (its replies follow no form of its own), then two turns.
    expect(stub.requests).toHaveLength(5);
    for (const body of stub.requests) expect(body).toMatchObject({ max_tokens: 512 });
  });

  it("stops on a 4xx that is not rate limiting, then verifies the tree and reports why", async () => {
    const stub = await startStubModel({ status: 404 });
    const ran = await swarmRun(`http://127.0.0.1:${stub.port}/v1`);
    await stub.close();
    // The check author's call met the 404 first; the loop's first turn met it again and stopped.
    expect(stub.requests).toHaveLength(2);
    // The run changed nothing, so R1 is unverified and the base's failing test is inherited.
    expect(ran.code).toBe(4);
    expect(ran.stdout).toMatch(/^stop {9}model-error: the model endpoint failed: HTTP 404/m);
    expect(ran.stdout).toMatch(/^state {8}incomplete$/m);
    expect(ran.stdout).toMatch(/^R1 {11}asked {4}Make half\(n\) return n \/ 2\.$/m);
    expect(ran.stdout).toMatch(/^ {13}status {3}unverified, witness none: no change observed$/m);
    expect(ran.stdout).toMatch(/^regression {3}unresolved \(1 inherited failure\(s\)\)$/m);
  });

  it("stops on a refused connection the same way", async () => {
    const stub = await startStubModel();
    await stub.close();
    const ran = await swarmRun(`http://127.0.0.1:${stub.port}/v1`);
    expect(ran.code).toBe(4);
    expect(ran.stdout).toMatch(
      /^stop {9}model-error: the model endpoint failed: connection refused at/m,
    );
    expect(ran.stdout).toMatch(/^regression {3}unresolved \(1 inherited failure\(s\)\)$/m);
  });

  it("finalizes a run stopped by SIGINT, SIGTERM or SIGHUP as cancelled and removes its worktree", async () => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      const stub = await startStubModel();
      const run = started(`http://127.0.0.1:${stub.port}/v1`);
      while (stub.requests.length === 0) await new Promise((wait) => setTimeout(wait, 50));
      run.child.kill(signal);
      const ran = await run.done;
      await stub.close();
      expect(ran.stdout).toContain(`\nstop         cancelled: stopped by ${signal}\n`);
      // Cancelled is its own exit code, the one the verifier's commands use for it.
      expect(ran.code).toBe(3);
      expect((await readdir(root)).filter((name) => name.includes(".swarm-"))).toEqual([]);
    }
  });

  it("passes the user's authorization to change tested behavior to the verifier and the report", async () => {
    const stub = await startStubModel();
    const ran = await swarmRun(`http://127.0.0.1:${stub.port}/v1`, [
      "--max-steps",
      "1",
      "--authorize-behavior-change",
    ]);
    await stub.close();
    const report = ran.stdout.match(/^report {7}(.+)$/m)?.[1] ?? "";
    expect(await readFile(report, "utf8")).toContain(
      "The user authorized a change of tested behavior (--authorize-behavior-change); expectations it superseded: none.",
    );
  });

  it("lets the step budget, not a fixed token count, end a run where no token budget is set", async () => {
    // 60 turns that each add some 4,000 tokens pass 1,000,000 prompt tokens in all, and every one
    // of them fits a budget of steps times context.
    // Two more than the turns: the check author's two attempts take the first two replies.
    const stub = await startStubModel({
      replies: Array.from(
        { length: 62 },
        (_, at) => `\`\`\`bash\necho ${at} ${"x".repeat(8000)}\n\`\`\``,
      ),
    });
    const ran = await swarmRun(`http://127.0.0.1:${stub.port}/v1`, [
      "--max-steps",
      "60",
      "--context",
      "100000",
    ]);
    await stub.close();
    expect(ran.stdout).toContain("stop         step-budget");
  });

  it("verifies with the installed dependencies when asked, where the lockfile does not install", async () => {
    // The manifest asks for a package the lockfile does not hold, so npm ci refuses.
    await writeFile(
      join(repo, "package.json"),
      '{"name":"f","version":"1.0.0","type":"module","dependencies":{"left-pad":"1.3.0"}}\n',
    );
    await writeFile(
      join(repo, "package-lock.json"),
      '{"name":"f","version":"1.0.0","lockfileVersion":3,"requires":true,"packages":{"":{"name":"f","version":"1.0.0"}}}\n',
    );
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["commit", "-qm", "lockfile"], { cwd: repo });
    const stub = await startStubModel();
    const endpoint = `http://127.0.0.1:${stub.port}/v1`;
    const prepared = await swarmRun(endpoint, ["--max-steps", "1"]);
    expect(prepared.stdout).toMatch(/^state {8}blocked$/m);
    expect(prepared.stdout).toMatch(/^blocked {6}the base's dependencies did not install/m);
    const linked = await swarmRun(endpoint, ["--max-steps", "1", "--linked-dependencies"]);
    await stub.close();
    expect(linked.stdout).toMatch(/^stop {9}step-budget$/m);
    expect(linked.stdout).toMatch(/^execution {4}host, not isolated/m);
  });

  it("refuses to write the author's checks into the tree the model works in", async () => {
    const ran = spawnSync(
      process.execPath,
      [
        cli,
        "run",
        "task",
        "--write-checks",
        "checks",
        "--endpoint",
        "http://127.0.0.1:9/v1",
        "--model",
        "stub",
      ],
      { cwd: repo, encoding: "utf8", env: { ...process.env, SWARM_HOME: join(root, "home") } },
    );
    expect(ran.stderr).toContain("--write-checks needs a directory outside the repository");
    expect(ran.status).not.toBe(0);
  });

  it("refuses linked dependencies in a container, which the verifier would refuse", async () => {
    const ran = spawnSync(
      process.execPath,
      [
        cli,
        "run",
        "task",
        "--linked-dependencies",
        "--endpoint",
        "http://127.0.0.1:9/v1",
        "--model",
        "m",
      ],
      { cwd: repo, encoding: "utf8", env: { ...process.env, SWARM_HOME: join(root, "home") } },
    );
    expect(ran.stderr).toContain("--linked-dependencies needs --host");
    expect(ran.status).not.toBe(0);
  });

  it("records a finished run in the model's record on this machine", async () => {
    const stub = await startStubModel();
    const endpoint = `http://127.0.0.1:${stub.port}/v1`;
    await swarmRun(endpoint, ["--max-steps", "1"]);
    await stub.close();
    const profiles = join(root, "home", "profiles");
    const [file] = await readdir(profiles);
    const profile = JSON.parse(await readFile(join(profiles, file ?? ""), "utf8"));
    // And under R1's kind, here the default the check author's unusable reply left.
    expect(profile.version).toBe(2);
    expect(profile.outcomes[`${endpoint}#stub`]).toEqual({
      complete: 0,
      other: 1,
      legacyOther: 0,
      unattributed: 0,
      kinds: { other: { complete: 0, other: 1, unattributed: 0 } },
    });
  });

  // Development runs under a named profile must not move a model under the prior for untried
  // models in the machine's record, or `auto` chooses a worse model for a measured pass.
  it("keeps a run under a named profile out of the machine's default record", async () => {
    const profiles = join(root, "home", "profiles");
    await mkdir(profiles, { recursive: true });
    const host = hostname();
    const machine = {
      hostname: host,
      platform: process.platform,
      arch: process.arch,
      totalMemory: totalmem(),
    };
    const seeded = `${JSON.stringify({ version: 1, machine, probes: {}, outcomes: { kept: { complete: 12, other: 2 } } }, null, 2)}\n`;
    await writeFile(join(profiles, `${host}.json`), seeded);
    const stub = await startStubModel();
    const endpoint = `http://127.0.0.1:${stub.port}/v1`;
    const ran = await swarmRun(endpoint, ["--max-steps", "1", "--profile", "dev"]);
    await stub.close();
    expect(ran.stdout).toContain("record       dev");
    expect(await readFile(join(profiles, `${host}.json`), "utf8")).toBe(seeded);
    const dev = JSON.parse(await readFile(join(profiles, `${host}@dev.json`), "utf8"));
    // Seeded from the default, so selection starts where the machine's record stands.
    expect(dev.profile).toBe("dev");
    expect(dev.outcomes.kept).toEqual({ complete: 12, other: 2, legacyOther: 2, unattributed: 0 });
    expect(await readdir(profiles)).toHaveLength(2);
    expect(dev.outcomes[`${endpoint}#stub`]).toMatchObject({ complete: 0, other: 1 });
  });

  it("writes no record at all under --no-record", async () => {
    const stub = await startStubModel();
    const endpoint = `http://127.0.0.1:${stub.port}/v1`;
    const ran = await swarmRun(endpoint, ["--max-steps", "1", "--no-record"]);
    await stub.close();
    expect(ran.stdout).toContain("record       default, read only (--no-record)");
    await expect(readdir(join(root, "home", "profiles"))).rejects.toThrow();
    // And where the machine has a record, it is left byte for byte as it was.
    const profiles = join(root, "home", "profiles");
    await mkdir(profiles, { recursive: true });
    const seeded = '{"version": 1, "a record this build cannot read": ';
    await writeFile(join(profiles, `${hostname()}.json`), seeded);
    const again = await startStubModel();
    await swarmRun(`http://127.0.0.1:${again.port}/v1`, ["--max-steps", "1", "--no-record"]);
    await again.close();
    expect(await readFile(join(profiles, `${hostname()}.json`), "utf8")).toBe(seeded);
    expect(await readdir(profiles)).toEqual([`${hostname()}.json`]);
  });
});
