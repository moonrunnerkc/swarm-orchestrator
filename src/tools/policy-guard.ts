import { realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { type ChildEnvironment, childEnvironment } from "swarm-verify/execution";
import { readShellCommand } from "./shell-command.ts";

/**
 * Credential paths denied by default. A workspace .env holding live keys is the
 * ordinary case, not the exotic one, so the denial is the default rather than a setting.
 */
const credentialPatterns: readonly RegExp[] = [
  /(^|\/)\.env[^/]*$/,
  /\.pem$/,
  /\.key$/,
  // Everything under .git: one file there (commondir, config, a hook) redirects or scripts the
  // git this harness runs on the host, and an edit is written on the host, not in a container.
  /(^|\/)\.git(\/|$)/,
  // The one optional config file may carry provider keys, so tools never read it.
  /(^|\/)swarm\.toml$/,
];

/**
 * Executables a run may use without asking. One definition, because a second copy is how a
 * command ends up allowed in one entry point and confirmed in another.
 */
/**
 * The toolchains here are the ones the gates themselves run: node's, and python's, go's and
 * rust's, which project detection assembles a tests gate from. A list that let the harness
 * run `pytest -q` as a gate and refused the model the same command left every Python task
 * unfinishable through the shell, which a campaign of fifty repositories showed. Each is an
 * interpreter, which is the residual the build guide names for node and npm already.
 */
export const defaultShellAllowlist: readonly string[] = [
  "cargo",
  "cat",
  "cd",
  "git",
  "go",
  "grep",
  "head",
  "ls",
  "node",
  "npm",
  "npx",
  "pwd",
  "pytest",
  "python",
  "python3",
  "sed",
  "tail",
  "wc",
];

/** The one path outside every workspace a command may name: it holds nothing and keeps nothing. */
const nullDevice = "/dev/null";

export interface PolicyGuardRules {
  readonly workspaceRoot: string;
  readonly homeDir: string;
  /** Executables the shell tool may run without asking. Anything else needs confirmation. */
  readonly shellAllowlist: readonly string[];
  /** Paths tools may never touch even inside the workspace, such as the session store. */
  readonly deniedRoots: readonly string[];
  /**
   * Resolves symlinks. Injected so the containment check can be exercised without a
   * real filesystem; defaults to the node implementation.
   */
  readonly realpath?: ((path: string) => string) | undefined;
  /**
   * The environment the harness itself was started with. Injected rather than read here so a
   * test can state what a run inherited; defaults to this process's own.
   */
  readonly inheritedEnvironment?: Readonly<Record<string, string | undefined>> | undefined;
  /**
   * HOME for a child process the run spawns. Never the operator's own: a command whose effect
   * a shell decides can reach `$HOME/.ssh` without naming a path anything here could rule on.
   */
  readonly childHomeDir: string;
  /** Task variables this run authorized by name, passed to child processes. */
  readonly authorizedEnvironmentNames?: readonly string[] | undefined;
}

type PolicyVerdict =
  | { readonly allowed: true; readonly absolutePath: string }
  | { readonly allowed: false; readonly reason: string };

export interface PolicyGuard {
  readonly workspaceRoot: string;
  /** What a child process this run spawns is given, built rather than inherited. */
  readonly childEnvironment: ChildEnvironment;
  /** Resolves a path against the workspace, refusing anything that escapes or is denied. */
  checkPath(candidate: string): PolicyVerdict;
  /** Why a path names a credential file of the workspace, or null: the one rule a container keeps. */
  credentialPath(candidate: string): string | null;
  /** Whether the command's executable is on the allowlist. */
  isCommandAllowed(command: string): boolean;
  /**
   * The executables the command needs that are not on the allowlist, each once, in command
   * order; empty where every one is listed; null where the string cannot be read, which asks
   * rather than assumes. What a run allowance is keyed on (ADR 0011).
   */
  disallowedExecutables(command: string): readonly string[] | null;
}

export function createPolicyGuard(policy: PolicyGuardRules): PolicyGuard {
  const realpath = policy.realpath ?? defaultRealpath;
  const workspaceRoot = realpath(resolve(policy.workspaceRoot));
  const homeDirectory = resolve(policy.homeDir);
  // Resolved through links like every request is, or a denied root under a symlinked directory
  // (macOS's /var and /tmp) never matches the resolved path a command names.
  const deniedRoots = [
    resolve(policy.homeDir, ".aws"),
    resolve(policy.homeDir, ".ssh"),
    ...policy.deniedRoots.map((path) => resolve(path)),
  ].flatMap((path) => {
    const resolved = resolveThroughLinks(path, realpath);
    return resolved === path ? [path] : [path, resolved];
  });

  const childHome = resolve(policy.childHomeDir);

  // Folded, because macOS and Windows are case-insensitive by default and `.ENV` opens `.env`
  // there while matching none of the patterns. The fold can only add denials.
  const credentialIn = (absolutePath: string): string | null => {
    const workspacePath = relative(workspaceRoot, absolutePath).split(sep).join("/");
    return credentialPatterns.some((pattern) => pattern.test(`/${workspacePath.toLowerCase()}`))
      ? `${workspacePath} matches the credential denylist (.env*, *.pem, *.key, .git/, swarm.toml)`
      : null;
  };

  return {
    workspaceRoot,

    childEnvironment: childEnvironment(policy.inheritedEnvironment ?? process.env, {
      homeDir: childHome,
      ...(policy.authorizedEnvironmentNames === undefined
        ? {}
        : { passThrough: policy.authorizedEnvironmentNames }),
    }),

    checkPath(candidate: string): PolicyVerdict {
      if (candidate.trim().length === 0) {
        return { allowed: false, reason: "the path is empty" };
      }

      // A path is one line. A model that runs its filename into the content beside it asked for
      // a file called "test.mjs\n<", and the workspace got one: it is not the file anything
      // else refers to, it counts against the declared file set, and the gate that caught it
      // named a path no reader could type back. Refusing says which character did it.
      const control = firstControlCharacter(candidate);
      if (control !== null) {
        return {
          allowed: false,
          reason:
            `the path holds a control character (0x${control.code.toString(16).padStart(2, "0")}) ` +
            `at position ${control.at}, so it is not one name. Pass the path on its own.`,
        };
      }

      // The null device is not a file: reading it yields nothing and writing to it discards.
      // `2>/dev/null` is the ordinary way a command quiets a stream, and a run refused it
      // because the device sits outside the workspace, then wrote the same intent as `2>&1`
      // beside a `$?`, which this reader cannot settle and so sends to confirmation. A policy
      // that denies the readable spelling and confirms the opaque one has the two backwards.
      if (candidate.trim() === nullDevice) {
        return { allowed: true, absolutePath: nullDevice };
      }

      const named = expandHome(candidate.trim(), homeDirectory);
      const requested = isAbsolute(named) ? resolve(named) : resolve(workspaceRoot, named);
      // Resolve symlinks first: a link inside the workspace pointing outside it is an escape.
      const absolutePath = resolveThroughLinks(requested, realpath);

      if (!isInside(workspaceRoot, absolutePath)) {
        return {
          allowed: false,
          reason: `${absolutePath} resolves outside the workspace ${workspaceRoot}`,
        };
      }

      for (const denied of deniedRoots) {
        if (isInside(denied, absolutePath) || isInsideIgnoringCase(denied, absolutePath)) {
          return { allowed: false, reason: `${absolutePath} is under the denied path ${denied}` };
        }
      }

      const credential = credentialIn(absolutePath);
      if (credential !== null) return { allowed: false, reason: credential };

      return { allowed: true, absolutePath };
    },

    credentialPath(candidate: string): string | null {
      const named = expandHome(candidate.trim(), homeDirectory);
      if (named.length === 0 || firstControlCharacter(named) !== null) return null;
      const requested = isAbsolute(named) ? resolve(named) : resolve(workspaceRoot, named);
      const absolutePath = resolveThroughLinks(requested, realpath);
      return isInside(workspaceRoot, absolutePath) ? credentialIn(absolutePath) : null;
    },

    isCommandAllowed(command: string): boolean {
      // Every command in the string, not the first one: the whole string reaches `/bin/sh -c`.
      // A string this cannot read is not allowed either, which asks rather than assumes.
      const read = readShellCommand(command);
      return read?.executables.every((name) => policy.shellAllowlist.includes(name)) ?? false;
    },

    disallowedExecutables(command: string): readonly string[] | null {
      const read = readShellCommand(command);
      if (read === null) {
        return null;
      }
      return [...new Set(read.executables.filter((name) => !policy.shellAllowlist.includes(name)))];
    },
  };
}

/**
 * `/bin/sh` expands a leading tilde before the command it runs ever opens anything, so a check
 * that reads `~/.ssh/id_rsa` as a relative name is ruling on a path nothing will touch. The
 * tildes this cannot expand are refused before they reach here.
 */
function expandHome(candidate: string, homeDirectory: string): string {
  if (candidate === "~") {
    return homeDirectory;
  }
  return candidate.startsWith("~/") ? join(homeDirectory, candidate.slice(2)) : candidate;
}

/** Scanned by code point rather than matched by a pattern, which cannot hold these literally. */
function firstControlCharacter(
  candidate: string,
): { readonly code: number; readonly at: number } | null {
  for (let at = 0; at < candidate.length; at += 1) {
    const code = candidate.charCodeAt(at);
    if (code < 0x20 || code === 0x7f) {
      return { code, at };
    }
  }
  return null;
}

function defaultRealpath(path: string): string {
  return realpathSync(path);
}

/**
 * Resolves the deepest existing ancestor through symlinks and re-appends the segments
 * that do not exist yet, so a path being created is checked as strictly as one being read.
 */
function resolveThroughLinks(path: string, realpath: (path: string) => string): string {
  const missingSegments: string[] = [];
  let current = path;

  for (;;) {
    try {
      return resolve(realpath(current), ...missingSegments);
    } catch {
      const parent = dirname(current);
      if (parent === current) {
        return path;
      }
      missingSegments.unshift(relative(parent, current));
      current = parent;
    }
  }
}

function isInside(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  return candidate.startsWith(root.endsWith(sep) ? root : root + sep);
}

/**
 * The same containment, case-folded, for the checks that deny.
 *
 * Only ever used to add a denial. Folding the workspace containment check instead would read a
 * differently cased path as inside the workspace, which is the fail-open direction and the one
 * this must not move in.
 */
function isInsideIgnoringCase(root: string, candidate: string): boolean {
  return isInside(root.toLowerCase(), candidate.toLowerCase());
}
