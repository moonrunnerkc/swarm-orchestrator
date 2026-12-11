import { describe, expect, it } from "vitest";
import denials from "./fixtures/quoted-path-denials-2026-11-01.json" with { type: "json" };
import { createPolicyGuard } from "./policy-guard.ts";
import { readShellPipeline } from "./shell-command.ts";
import { pathsWhereTheyRun } from "./working-directories.ts";

/**
 * Path refusals from the acceptance sessions of 2026-11-01, verbatim from their ledgers. Of the
 * 46 path refusals across the 46 sessions, 9 named text inside a quoted argument: a sed `a`
 * command's inserted test source (`/--max-budget-usd`, `/requires`) and sed addresses
 * (`/function reproCommand/,/}/p`). The `outside-path` records are a sample of the 33 that named
 * a path outside the workspace the command really opens, and stay refused.
 */
type Denial = (typeof denials)[number];

function guardFor(denial: Denial) {
  return createPolicyGuard({
    workspaceRoot: denial.workspace,
    homeDir: "/Users/brad",
    childHomeDir: "/tmp/swarm-test-child-home",
    shellAllowlist: [],
    deniedRoots: [],
    realpath: (path) => path,
  });
}

/** The chokepoint's path check: every offered operand through the guard, first refusal wins. */
function firstDenial(denial: Denial): string | null {
  const paths = pathsWhereTheyRun(denial.command, () => false);
  if (paths === null) return "unreadable";
  const guard = guardFor(denial);
  for (const operand of paths) {
    const verdict = guard.checkPath(operand);
    if (!verdict.allowed) return verdict.reason;
  }
  return null;
}

/** The recorded reason with the host's symlinked prefixes taken off, as the injected realpath sees it. */
const unlinked = (detail: string) =>
  detail.replace(/^\/private(?=\/tmp\/)/, "").replace(/^\/System\/Volumes\/Data(?=\/)/, "");

const named = (detail: string) => detail.split(" resolves outside the workspace ")[0] ?? "";

const quoted = denials.filter((denial) => denial.kind === "quoted-text");
const outside = denials.filter((denial) => denial.kind === "outside-path");

describe("the path refusals of 2026-11-01 on text inside a quoted argument", () => {
  it("each named text from sed's script argument, which sed reads as a program", () => {
    expect(quoted).toHaveLength(9);
    for (const denial of quoted) {
      const scripts = (readShellPipeline(denial.command) ?? [])
        .filter((one) => one.executable === "sed")
        .map((one) => one.arguments.find((word) => !word.startsWith("-")) ?? "");
      expect(
        scripts.some((script) => script.includes(named(denial.detail))),
        `${denial.session}:${denial.sequence}`,
      ).toBe(true);
    }
  });

  it("are not refused in a container, where only a credential file a command names is", () => {
    for (const denial of quoted) {
      const paths = pathsWhereTheyRun(denial.command, () => false) ?? [];
      const guard = guardFor(denial);
      expect(
        paths.map((path) => guard.credentialPath(path)).filter((reason) => reason !== null),
        `${denial.session}:${denial.sequence}`,
      ).toEqual([]);
    }
  });

  it("still refuse, on the host, the file one of them writes outside the workspace", () => {
    const written = quoted.filter((denial) => denial.command.includes("> /tmp/cli_test_new.ts"));
    expect(written.length).toBeGreaterThan(0);
    for (const denial of written) {
      const paths = pathsWhereTheyRun(denial.command, () => false) ?? [];
      expect(paths.some((path) => !guardFor(denial).checkPath(path).allowed)).toBe(true);
      expect(paths).toContain("/tmp/cli_test_new.ts");
    }
  });
});

describe("the path refusals of 2026-11-01 on a path outside the workspace", () => {
  it("are still refused, on the same path", () => {
    expect(outside.length).toBeGreaterThan(0);
    for (const denial of outside) {
      expect(firstDenial(denial), `${denial.session}:${denial.sequence}`).toBe(
        unlinked(denial.detail),
      );
    }
  });
});
