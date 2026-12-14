import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stopAt } from "./progress.ts";
import { bash, fixture, scripted, write } from "./test-doubles.ts";

/** The purposes of the harness's own check runs, in order, read from the session's ledger. */
async function harnessCheckPurposes(session: string): Promise<string[]> {
  const lines = (await readFile(join(session, "ledger.jsonl"), "utf8")).split("\n");
  const purposes: string[] = [];
  for (const line of lines.filter((one) => one.length > 0)) {
    const entry = JSON.parse(line) as { type: string; payloadDigest: string };
    if (entry.type !== "tool-call") continue;
    const blob = join(session, "blobs", `${entry.payloadDigest.split(":")[1]}.json`);
    const payload = JSON.parse(await readFile(blob, "utf8")) as Record<string, unknown>;
    if (payload.tool === "harness-check" && payload.decision === "requested")
      purposes.push(String(payload.purpose));
  }
  return purposes;
}

const moduleTest = (name: string, call: string, value: number) =>
  `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { ${name} } from "../${name}.mjs";\ntest("${name} holds", () => assert.equal(${call}, ${value}));\n`;

// A repository of several modules, each with its own test file.
const modules = {
  "twice.mjs": "export const twice = (n) => n * 2;\n",
  "test/twice.test.mjs": moduleTest("twice", "twice(3)", 6),
  "third.mjs": "export const third = (n) => n / 3;\n",
  "test/third.test.mjs": moduleTest("third", "third(9)", 3),
  "square.mjs": "export const square = (n) => n * n;\n",
  "test/square.test.mjs": moduleTest("square", "square(3)", 9),
};

describe("the declared suite runs whole only where a completion is at stake", () => {
  // Running the whole suite after every turn that changes the tree costs most of a run's wall
  // time once R1's checks hold. The per-turn regression is the tests the change reaches; the
  // whole suite runs at the base and at the first completion.
  it("runs the whole suite at most twice over a 20-turn run", async () => {
    const breakTwice = bash(
      [
        "cat > half.mjs <<'EOF'\nexport const half = (n) => n / 2;\nEOF",
        "cat > twice.mjs <<'EOF'\nexport const twice = (n) => n * 3;\nEOF",
      ].join("\n"),
    );
    const notes = Array.from({ length: 18 }, (_, at) => bash(`echo '// note ${at}' >> third.mjs`));
    const mendTwice = write("twice.mjs", "export const twice = (n) => n * 2;");
    const model = scripted([breakTwice, ...notes, mendTwice]);
    const ran = await (await fixture(modules)).run(model, { maxSteps: 25 });

    expect(ran.report.state).toBe("complete");
    expect(ran.report.resources.steps).toBe(20);
    const purposes = await harnessCheckPurposes(ran.sessionDirectory);
    const whole = purposes.filter((one) => /^(base|suite): /.test(one));
    expect(whole.length).toBeLessThanOrEqual(2);
    // The regression the first change made is still read the next turn, from the tests it reaches.
    expect(model.seen[1]?.at(-1)?.content).toMatch(/newly failing: test\/twice\.test\.mjs/);
    expect(ran.report.resources.suiteRuns).toBe(whole.length);
  });

  // A module most of the suite imports: the tests a change to it reaches are nearly all of
  // them, and run narrowly they cost a whole run and then need one more to confirm what fails.
  it("runs the suite itself, once, where a change reaches most of it", async () => {
    const files = {
      ...modules,
      "shared.mjs": "export const one = 1;\n",
      "twice.mjs":
        'import { one } from "./shared.mjs";\nexport const twice = (n) => n * 2 * one;\n',
      "third.mjs":
        'import { one } from "./shared.mjs";\nexport const third = (n) => (n / 3) * one;\n',
      "square.mjs":
        'import { one } from "./shared.mjs";\nexport const square = (n) => n * n * one;\n',
    };
    const add = bash(
      "cat > half.mjs <<'EOF'\nexport const half = (n) => n / 2;\nEOF\necho '// noted' >> shared.mjs",
    );
    const ran = await (await fixture(files)).run(scripted([add]), { maxSteps: 6 });

    expect(ran.report.state).toBe("complete");
    const purposes = await harnessCheckPurposes(ran.sessionDirectory);
    expect(purposes.filter((one) => one.startsWith("affected: "))).toEqual([]);
    expect(purposes.filter((one) => one.startsWith("suite: "))).toHaveLength(1);
  });

  // A test whose result depends on what ran beside it passes in the whole suite and fails among
  // the few files a change reaches. Told of it, a model chases a failure its change did not make.
  it("does not report a test that fails only in the narrower run, once the whole suite passes it", async () => {
    const marker = `join(tmpdir(), "swarm-order-" + createHash("sha256").update(process.cwd()).digest("hex"))`;
    const imports = `import { createHash } from "node:crypto";\nimport { existsSync, rmSync, writeFileSync } from "node:fs";\nimport { tmpdir } from "node:os";\nimport { join } from "node:path";\nimport { test } from "node:test";\nimport assert from "node:assert/strict";\n`;
    const files = {
      ...modules,
      // Leaves a marker the other test needs: present in a whole run, absent in a narrower one.
      "test/third.test.mjs": `${imports}import { third } from "../third.mjs";\nwriteFileSync(${marker}, "");\ntest("third holds", () => assert.equal(third(9), 3));\n`,
      "test/order.test.mjs": `${imports}import { twice } from "../twice.mjs";\ntest("order holds", async () => {\n  const file = ${marker};\n  for (let at = 0; at < 30 && !existsSync(file); at += 1) await new Promise((r) => setTimeout(r, 100));\n  const there = existsSync(file);\n  rmSync(file, { force: true });\n  assert.ok(there && twice(1) === 2);\n});\n`,
    };
    const add = bash(
      "cat > half.mjs <<'EOF'\nexport const half = (n) => n / 2;\nEOF\necho '// doubled' >> twice.mjs",
    );
    const model = scripted([add]);
    const ran = await (await fixture(files)).run(model, { maxSteps: 6 });

    expect(ran.report.state).toBe("complete");
    const purposes = await harnessCheckPurposes(ran.sessionDirectory);
    expect(purposes.some((one) => one.startsWith("confirm: "))).toBe(true);
    const told = model.seen.flatMap((messages) => messages.map((one) => one.content)).join("\n");
    expect(told).not.toMatch(/newly failing/);
  });

  // R1's claims can hold while the change breaks tests that passed at the base; a stop that says
  // only that 3 turns changed nothing hides the regression.
  it("names the regression where a stop leaves every requirement passing", async () => {
    const breakTwice = bash(
      [
        "cat > half.mjs <<'EOF'\nexport const half = (n) => n / 2;\nEOF",
        "cat > twice.mjs <<'EOF'\nexport const twice = (n) => n * 3;\nEOF",
      ].join("\n"),
    );
    // Reading after the change is news for twice the stall's length; the six after end the run.
    const reads = Array.from({ length: 3 * stopAt }, (_, at) => bash(`echo ${at}`));
    const model = scripted([breakTwice, ...reads]);
    const ran = await (await fixture(modules)).run(model, { maxSteps: 25 });
    expect(ran.stop).toBe("no-progress");
    expect(ran.report.reason).toBe(
      "6 turns in a row showed nothing new and changed neither the tree, the requirements nor any check's result; the last was a command that printed what the run had already seen; every requirement's checks pass, and the change breaks tests that passed at the base: test/twice.test.mjs::twice holds",
    );
    // The nudge before it says the same.
    expect(model.seen[2 * stopAt + 5]?.at(-1)?.content).toContain(
      "The change breaks tests that passed at the base: test/twice.test.mjs::twice holds.",
    );
  });

  // A test file the model adds can fail to import while no test that passed at the base breaks.
  // A note saying only that nothing newly failed leaves the model looking for an error it is
  // never shown.
  it("shows a test the change adds that fails, with what it printed", async () => {
    const broken = `import { test } from "node:test";\nimport { thrice } from "../twice.mjs";\ntest("thrice", () => thrice(1));\n`;
    const model = scripted([write("test/thrice.test.mjs", broken), bash("ls")]);
    await (await fixture(modules)).run(model, { maxSteps: 2 });
    const shown = model.seen[1]?.at(-1)?.content ?? "";
    expect(shown).toContain("tests the change adds that fail: ");
    expect(shown).toMatch(/does not provide an export named 'thrice'/);
  });

  // A model warned that one more quiet turn ends the run may send its fix in a reply refused for
  // its form; the refusal is not that quiet turn.
  it("does not count a reply refused for its form as a turn that changed nothing", async () => {
    const breakTwice = bash(
      [
        "cat > half.mjs <<'EOF'\nexport const half = (n) => n / 2;\nEOF",
        "cat > twice.mjs <<'EOF'\nexport const twice = (n) => n * 3;\nEOF",
      ].join("\n"),
    );
    const mend = write("twice.mjs", "export const twice = (n) => n * 2;");
    const model = scripted([breakTwice, bash("ls"), bash("pwd"), `${mend}\n${bash("ls")}`, mend]);
    const ran = await (await fixture(modules)).run(model, { maxSteps: 25 });
    expect(model.seen[4]?.at(-1)?.content).toContain("more than one fenced block");
    expect(ran.report.state).toBe("complete");
  });

  // Where the user's check passes and the task asks for tests, R1 stays open. A change can still
  // break a test that runs the CLI as a process, which no import reaches; only the whole suite
  // shows it to the model.
  it("runs the suite once the independent checks pass, though the task still asks for tests", async () => {
    const cli = {
      "cli.mjs": 'import { twice } from "./twice.mjs";\nconsole.log(twice(3));\n',
      "test/cli.test.mjs": `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { execFileSync } from "node:child_process";\ntest("the cli prints 6", () => assert.equal(execFileSync(process.execPath, ["cli.mjs"], { encoding: "utf8" }), "6\\n"));\n`,
    };
    const fixAndBreak = bash(
      [
        "cat > half.mjs <<'EOF'\nexport const half = (n) => n / 2;\nEOF",
        "cat > cli.mjs <<'EOF'\nimport { twice } from \"./twice.mjs\";\nconsole.log(twice(3), 'loaded');\nEOF",
      ].join("\n"),
    );
    const model = scripted([fixAndBreak, bash("ls")]);
    const probe = await fixture({ ...modules, ...cli }, "Make half(n) return n / 2, with a test.");
    await probe.run(model, { maxSteps: 2 });
    expect(model.seen[1]?.at(-1)?.content).toMatch(/newly failing: test\/cli\.test\.mjs/);
  });
});
