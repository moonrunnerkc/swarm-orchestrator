import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type { Chokepoint } from "../tools/chokepoint.ts";
import { editText, type FileEdit } from "../tools/file-edit.ts";
import { readShellCommand } from "../tools/shell-command.ts";
import { comparableOutput } from "./comparable-output.ts";
import { type CommandFact, evidenceRef, excerptBytes } from "./exchange.ts";
import { outputCap, truncate } from "./prompt.ts";
import { reclaimNote, reclaimWithheld } from "./reclaim.ts";

export interface CommandStep {
  /** What the model reads next turn. */
  readonly note: string;
  readonly fact: CommandFact;
  /** The output as the no-progress rule compares it, with clocks and durations taken out. */
  readonly comparable: string;
  /** For an edit, what an old turn shows in place of a long block; null for a command. */
  readonly brief: string | null;
  /** Whether the harness put back a withheld path the action wrote. */
  readonly undone: boolean;
  /** An earlier turn of the run ran this command and got this result. */
  readonly same: boolean;
}

/** The saved output a command printed whole, by its path; null for any other command. */
async function rereadOutput(command: string, directory: string, output: string) {
  if (!command.includes("outputs/")) return null;
  for (const name of await readdir(directory).catch(() => [])) {
    const kept = await readFile(join(directory, name), "utf8").catch(() => null);
    if (kept !== null && kept.trim() === output.trim()) return join(directory, name);
  }
  return null;
}

/** Files one command can name in a digest line; the rest are left out. */
const filesKept = 12;

/** The words of a command that name files in the workspace, as paths relative to it. */
async function filesNamed(command: string, root: string): Promise<string[]> {
  const named: string[] = [];
  for (const word of new Set(readShellCommand(command)?.operands ?? [])) {
    const path = relative(root, resolve(root, word));
    if (path === "" || path.startsWith("..") || isAbsolute(path) || path.startsWith(".swarm/")) {
      continue;
    }
    const isFile = await stat(join(root, path)).then(
      (found) => found.isFile(),
      () => false,
    );
    if (isFile) named.push(path);
    if (named.length === filesKept) break;
  }
  return named;
}

/**
 * One command through the chokepoint. The ledger record the chokepoint writes holds the whole
 * output and is its evidence. Output longer than an old turn's excerpt is also copied into the
 * workspace under the record's name, where the model may read it again: the session store that
 * holds the ledger is denied to the model, because the sealed checks live there too.
 */
export async function runCommandStep(input: {
  readonly chokepoint: Chokepoint;
  /** A shell command, or an edit block, which goes through the same chokepoint. */
  readonly action: { readonly command: string } | { readonly edit: FileEdit };
  readonly step: number;
  /** Where whole outputs are copied, and the workspace root paths are shown relative to. */
  readonly outputs: { readonly directory: string; readonly root: string };
  /** The turn each command and result of this run was first seen at, which this call adds to. */
  readonly seen: Map<string, number>;
  /** The authored checks' paths: in the tree only while the harness runs them. */
  readonly withheld?: readonly string[];
}): Promise<CommandStep & { readonly output: string }> {
  const isEdit = "edit" in input.action;
  const command = "edit" in input.action ? editText(input.action.edit) : input.action.command;
  const outcome =
    "edit" in input.action
      ? await input.chokepoint.edit(input.action.edit)
      : await input.chokepoint.run(input.action.command);
  const evidence = evidenceRef(outcome.record);
  const reclaimed = await reclaimWithheld(
    input.outputs.root,
    input.withheld ?? [],
    input.outputs.directory,
    evidence,
  );
  const bytes = Buffer.byteLength(outcome.output);
  let saved: string | null = null;
  if (bytes > excerptBytes) {
    // A command that printed a saved output whole is shown that file again, not a new copy.
    const reread = await rereadOutput(command, input.outputs.directory, outcome.output);
    await mkdir(input.outputs.directory, { recursive: true });
    const path = reread ?? join(input.outputs.directory, `${evidence}.txt`);
    if (reread === null) await writeFile(path, outcome.output);
    saved = relative(input.outputs.root, path);
  }
  // A runner that prints its clock never prints the same bytes twice, so the result is compared
  // without clocks, durations and temporary paths.
  const comparable = comparableOutput(outcome.output);
  const key = `${command}\u0000${comparable}`;
  const first = input.seen.get(key);
  const same = first !== undefined;
  if (!same) input.seen.set(key, input.step);
  // At temperature 0 a model can go round a few commands and their unchanged output forever.
  const again = same
    ? `This is the ${isEdit ? "edit you sent" : "command you ran"} at turn ${first}, and its result is unchanged (times and durations aside): sending it again shows nothing new.\n`
    : "";
  const exitCode = outcome.decision === "allowed" ? outcome.exitCode : null;
  const status = outcome.decision === "allowed" ? `exit code: ${exitCode}` : outcome.decision;
  // Read whole, the saved file is clipped as this was: the model is told how to read a part.
  const lines = outcome.output.split("\n").length;
  const where =
    saved !== null && bytes > outputCap
      ? `\n[full output: ${saved}, ${lines} lines. Printed whole it is cut in the middle again: read the part you need with \`sed -n '<first>,<last>p' ${saved}\`, or search it with \`grep -n\`]`
      : "";
  const lastLine = outcome.output.trimEnd().split("\n").at(-1)?.trim() ?? "";
  const ok = outcome.decision === "allowed" && exitCode === 0;
  // A model that reads the authored test's path is told why it is not in the tree, not just
  // that there is no such file.
  const named = isEdit
    ? []
    : (input.withheld ?? []).filter(
        (path) => command.includes(basename(path)) && !reclaimed.some((one) => one.path === path),
      );
  const withheld = [
    ...reclaimed.map(reclaimNote),
    ...named.map(
      (path) =>
        `\n[${path} is the independent check written apart from your change. The harness withholds its source and lays it in only while it runs it, so it is not in the tree. What it reports after each change, its failing cases and their errors, is in the checks note; change the code until they pass.]`,
    ),
  ];
  return {
    note: `${again}${status}\n${truncate(outcome.output)}${where}${withheld.join("")}`,
    fact: {
      step: input.step,
      command,
      decision: outcome.decision,
      exitCode,
      evidence,
      output: saved,
      files:
        "edit" in input.action
          ? [input.action.edit.path]
          : await filesNamed(input.action.command, input.outputs.root),
      why: ok || lastLine.length === 0 ? null : lastLine,
    },
    comparable,
    brief:
      "edit" in input.action
        ? `(a ${input.action.edit.mode} block for ${input.action.edit.path}; not repeated here)`
        : null,
    output: outcome.output,
    undone: reclaimed.length > 0,
    same,
  };
}
