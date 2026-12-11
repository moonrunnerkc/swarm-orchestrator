import type { Requirement } from "swarm-verify";
import { z } from "zod";
import type { ShownFile } from "./base-facts.ts";
import type { TestConventions } from "./test-conventions.ts";

const authorKinds = ["fix", "feature", "refactor", "upgrade", "other"] as const;
export type AuthorKind = (typeof authorKinds)[number];

export const authorPrompt = [
  "You write the acceptance checks for a change another engineer is about to make. You never see",
  "their change. You see the task as the user wrote it and how this repository writes its tests.",
  "Your checks decide whether the work is done, so they must fail on the repository as it is now",
  "and pass once the task is done exactly as written.",
  "",
  "Reply with one JSON object and nothing else:",
  '  {"kind": "fix" | "feature" | "refactor" | "upgrade" | "other", "test": "...", "claims": [...]}',
  "`kind` says what the task is. `test` is a whole test file as one string, or an empty string",
  "where the kind has none. `claims` is an array of structure claims, empty where it has none.",
  "- fix: behavior that is wrong now and the task says how it should be.",
  "- feature: new behavior: an option, a function, a field, an output.",
  "- refactor: code moves or is restructured and behavior stays the same.",
  "- upgrade: dependencies move to new versions, with what that needs.",
  "",
  "Then, for a fix, a feature or other: first list, as comments at the top of the test file,",
  "every behavior the task states, each function, option, module or message it names; then one",
  "test for each item on the list. A behavior the list leaves out is one nobody checks.",
  "`test` holds the whole",
  "test file. It is laid at the path given below, beside the example test, so import the code the",
  "way the example does. Call the repository's real code: import what the files shown below",
  "export, with the fields and values their declarations and data have. Where the behavior is",
  "reached over HTTP, start the application inside the test the way its entry file does, on port 0",
  "so the system picks a free one, send it real requests with fetch, and close it before the",
  "first assertion, so a failed one does not leave it listening. Never define in the test file the function, handler, route or data the task asks for: a",
  "test of its own placeholder checks nothing and is refused. What the task asks for and the base",
  "lacks is reached through the real entry (a request that is answered 404 now, an export that",
  "is undefined now), so the test fails now and passes once the work is done.",
  "One test per behavior the task states, using the task's own names,",
  "values, orders and messages. Test only what the task states, and nothing about form it does not",
  "state: where it says a message names some things, check that it contains each of them, one",
  "by one, never their joining words, punctuation or order; where it says an error happens,",
  "check that it throws and names what the task says it names.",
  "While your test runs, it and the change are uncommitted files in the working tree, it may be",
  "judged in a container with only the repository's own dependencies (no tools or programs from",
  "this machine), and no credentials or keys are set. Where the code checks such things before doing",
  "the work (a clean tree, a key, a program on PATH, a config file), mock what the repository's own",
  "tests mock where they call the same code, or test the function that does the work; a check",
  "the code refuses to run fails on every tree. Where a case drives the code through setup of its",
  "own (mocks, a repository, a home, arguments, keys), add a case titled `control: ...` (in Python",
  "`test_control_...`) that drives behavior that succeeds now through the same setup, such as the",
  "same call without the new option, and asserts the work was reached (the mocked call made, the",
  "result returned), and never that the new behavior is absent, which a correct change would fail;",
  "the harness runs it before the change, and a control that fails, or makes the",
  "code print an error, shows the setup does not reach the code.",
  "",
  "For a refactor: `claims` holds the structure claims about the modules the task names, read",
  "by the language's own parser, and `test` is empty. Each claim is one of:",
  '  {"path": "a/new.py", "symbol": "moved_name"}                    the module defines the name',
  '  {"path": "a/old.py", "symbol": "moved_name", "absent": true}    the module no longer defines it',
  '  {"path": "a/old.py", "symbol": "moved_name", "provides": true}  an importer still gets it there',
  '  {"path": "a/pkg/__init__.py"}                                    the file exists',
  '  {"path": "tests/test_old.py", "absent": true}                    the file is gone',
  "Paths are the repository's own, from its root, as the definitions below show where code lives;",
  "where the task's wording names a path the repository does not have, use the repository's.",
  "Claim a name only where the module defines it itself (def, class, an assignment), not where it",
  "imports it. Name a new file only where the wording names it: where it says to move files into a",
  "package or directory, the names inside are the mover's choice, so claim the package's file",
  "exists and the old file is gone or still provides each name. Where the wording names the new",
  "module, name each definition it moves twice: defined in the new module, no longer defined in",
  "the old one; where the task says old imports keep working, add a provides claim for each name.",
  "",
  "For an upgrade: the kind alone; the versions are read from the task's wording by code. Where",
  "the task also asks for code to change with them (a version it installs, a call it adapts),",
  "`test` holds a test file for that behavior, as for a feature.",
].join("\n");

/**
 * What the author is shown: the requirement as recorded, and the repository's conventions. For an
 * obligation, a part of the task set apart, the whole task is shown for context and the checks
 * are for that part alone.
 */
export function authorRequest(
  requirement: Requirement,
  conventions: TestConventions | null,
  task = requirement.text,
): string {
  const assumptions =
    requirement.assumptions.length === 0 ? "none" : requirement.assumptions.join("; ");
  const head =
    requirement.id === "R1"
      ? [`Task (${requirement.id}, as the user wrote it):`, requirement.text, ""]
      : [
          "The whole task, as the user wrote it, for context:",
          task,
          "",
          `Write the checks for this part of it alone (${requirement.id}, in the user's words):`,
          requirement.text,
          "The rest of the task has checks of its own; check nothing but this part.",
          "",
        ];
  head.push(`Assumptions recorded: ${assumptions}`, "");
  if (conventions === null)
    return [
      ...head,
      "No test runner was recognized in this repository, so no test file can run here.",
    ].join("\n");
  return [
    ...head,
    `Test runner: ${conventions.runner}; test files live under: ${conventions.roots.join(", ")}`,
    `Your test file is laid at: ${conventions.pathFor(requirement.id)}`,
    `and run with: ${conventions.commandFor(conventions.pathFor(requirement.id))}`,
    "",
    "Where the names the task uses are defined now (import them from these modules):",
    ...(conventions.definitions.length === 0
      ? ["- none of them is defined yet"]
      : conventions.definitions.map(
          (one) => `- ${one.name}: ${one.path}:${one.line}: ${one.text}`,
        )),
    "A module or name the task asks for that is not listed does not exist yet.",
    "",
    ...conventions.runtime,
    ...(conventions.runtime.length === 0 ? [] : [""]),
    ...shownFiles(conventions.facts),
    ...(conventions.facts.length === 0 ? [] : [""]),
    `Example test from this repository (${conventions.example.path}):`,
    "```",
    conventions.example.content,
    "```",
  ].join("\n");
}

/** Files of the base as the author reads them, each under its path. */
export const shownFiles = (files: readonly ShownFile[]): string[] =>
  files.flatMap((file) => [
    `${file.path}, as the base has it${file.whole ? "" : " (imports and declarations, no bodies)"}:`,
    "```",
    ...file.lines,
    "```",
  ]);

export type ParsedAuthor =
  | {
      readonly kind: AuthorKind;
      readonly test: string | null;
      readonly claims: readonly unknown[] | null;
      readonly problem: string | null;
    }
  | { readonly kind: null; readonly problem: string };

/**
 * The schema the runtime holds an author's reply to. Every field is always present, so the kind
 * cannot be left out and nothing has to be found in prose.
 */
export const authorSchema = {
  type: "object",
  properties: {
    kind: { type: "string", enum: [...authorKinds] },
    test: { type: "string" },
    claims: { type: "array", items: { type: "object" } },
  },
  required: ["kind", "test", "claims"],
} as const;

const authorReply = z.object({
  kind: z.enum(authorKinds),
  test: z.string().optional(),
  claims: z.array(z.unknown()).optional(),
});

/** The kind, the test file and the claims an author's reply holds, or why it holds none. */
export function parseAuthor(reply: string): ParsedAuthor {
  let json: unknown;
  try {
    // An endpoint that does not enforce the schema may still wrap the object in prose or a fence.
    json = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
  } catch {
    return { kind: null, problem: "the reply is not the JSON object asked for" };
  }
  const read = authorReply.safeParse(json);
  if (!read.success) {
    const issue = read.error.issues[0];
    return {
      kind: null,
      problem: `the reply's JSON is not the object asked for: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`,
    };
  }
  const { kind, test = "", claims = [] } = read.data;
  return {
    kind,
    test: test.trim().length === 0 ? null : `${test.trimEnd()}\n`,
    claims: claims.length === 0 ? null : claims,
    problem: null,
  };
}
