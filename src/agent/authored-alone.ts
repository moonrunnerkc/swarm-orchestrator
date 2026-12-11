import type { Chokepoint } from "../tools/chokepoint.ts";
import {
  controlTitles,
  type FailingCase,
  layFile,
  onlyCase,
  passedAlone,
  plainOutput,
  removeLaid,
} from "./authored-cases.ts";
import type { AuthoredTest } from "./check-author.ts";

const printedError = /^(?:error|fatal|ERROR|FATAL)\b:? (.+)$/gm;

/**
 * The failing cases that pass when run alone at the base: their failure there came from what the
 * cases before them left behind, so no change to the code decides them. A case that reads a
 * mock's first call, which an earlier case made itself, fails on every tree; alone, it passes.
 */
export async function passingAlone(
  chokepoint: Chokepoint,
  workspace: string,
  test: Omit<AuthoredTest, "atBase">,
  cases: readonly FailingCase[],
): Promise<FailingCase[]> {
  const leaning: FailingCase[] = [];
  for (const one of cases) {
    const alone = onlyCase(test.command, one.title);
    if (alone === null) return [];
    await layFile(workspace, test.path, test.content);
    const ran = await chokepoint
      .check(alone, `authored case "${one.title}", alone at the base`)
      .finally(() => removeLaid(workspace, test.path));
    if (ran.decision === "allowed" && ran.exitCode === 0 && passedAlone(ran.output, one.title))
      leaning.push(one);
  }
  return leaning;
}

/**
 * Why a control case, run alone at the base, shows the code refused before the work: it printed
 * an error, where a control drives behavior that succeeds now. A control passes by its own assertions, which
 * can hold with the work never reached. A main() run in an empty directory prints that it is
 * not a git repository and returns, and a control's assertion on a call that never comes holds
 * anyway.
 */

export async function controlsRefused(
  chokepoint: Chokepoint,
  workspace: string,
  test: Omit<AuthoredTest, "atBase">,
): Promise<string | null> {
  for (const title of controlTitles(test.content)) {
    const alone = onlyCase(test.command, title);
    if (alone === null) return null;
    await layFile(workspace, test.path, test.content);
    const ran = await chokepoint
      .check(alone, `authored control "${title}", alone at the base`)
      .finally(() => removeLaid(workspace, test.path));
    // A control the filter did not reach showed nothing: a title the runner cannot select.
    if (ran.decision === "allowed" && ran.exitCode === 0 && !passedAlone(ran.output, title))
      return `its control case "${title}" did not run when selected by name, so nothing shows the setup reaches the code; give each case a plain title of its own`;
    // A runner's own report (a coverage threshold) is not the code refusing.
    const printed = [...plainOutput(ran.output).matchAll(printedError)].find(
      (match) => !/coverage/i.test(match[0]),
    );
    if (printed !== undefined)
      return `its control case "${title}" makes the code print "${printed[0].trim().slice(0, 200)}" at the base: a control drives behavior that succeeds now, so the setup does not reach the code; set it up as the repository's own tests do`;
  }
  return null;
}
