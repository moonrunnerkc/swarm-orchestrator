import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type BehaviorCheckInput,
  type ExecutionPolicy,
  type Producer,
  requestVersion,
  snapshotWorkingTree,
  type TrustedCheck,
  type VerifyResult,
  verifierVersion,
  verify,
} from "swarm-verify";
import { lockfileInstall } from "swarm-verify/execution";
import type { EvidenceRecorder } from "../evidence/session.ts";
import { feedbackOf } from "./feedback.ts";
import type { HeldResult, Snapshot } from "./finalize.ts";
import type { Verification } from "./loop.ts";
import { type RequirementRecord, recordSha256 } from "./requirement-record.ts";

export { swarmHome } from "swarm-verify/execution";

/**
 * Dependencies are installed fresh from the lockfile where the repository has one the verifier
 * installs from, so results are reproducible and upgrades are judged on their own lockfile.
 * Without one, the workspace's installed tree is linked, which the result reports as not
 * reproducible.
 */
export const dependencyPolicy = async (workspace: string): Promise<"prepare" | "linked"> =>
  (await lockfileInstall(workspace)) === null ? "linked" : "prepare";

/** The ledger as written so far: its digest and how many records it holds, for the signature. */
async function ledgerPrefix(
  path: string,
): Promise<{ readonly ledgerSha256: string; readonly ledgerRecords: number }> {
  const text = await readFile(path, "utf8");
  const records = text.split("\n").filter((line) => line.length > 0).length;
  return { ledgerSha256: createHash("sha256").update(text).digest("hex"), ledgerRecords: records };
}

/** Time held back for final verification before the first one has been timed. */
const defaultReserveMs = 120_000;

/** A verification runs the suite at the base, on the change and on one mutant, and reruns failures. */
const suiteRuns = 4;

/**
 * The time to hold back for final verification: one and a half times the last one, once one
 * has been timed, and until then what its runs of the suite cost, never under the default. A
 * suite of minutes is verified in several times that, and a run that held back less was
 * stopped at the wall mid-verification with nothing delivered.
 */
export function verificationReserveMs(timedMs: number | null, suiteMs: number): number {
  if (timedMs !== null) return Math.max(30_000, Math.ceil(timedMs * 1.5));
  return Math.max(defaultReserveMs, suiteRuns * suiteMs);
}

/**
 * The time a run has left for turns. A turn that edits is followed by the affected tests and a
 * run of the suite to confirm what they show, so it costs two suite runs more than its reply.
 */
export function turnTime(
  deadline: number,
  verifier: Pick<Verifier, "reserveMs">,
  suiteMs: number,
  maxWallMs: number | null,
): { readonly leftMs: number; readonly wallMs: number; readonly checkedMs: number } {
  return {
    leftMs: deadline - Date.now() - verifier.reserveMs(suiteMs),
    wallMs: maxWallMs ?? Number.POSITIVE_INFINITY,
    checkedMs: 2 * suiteMs,
  };
}

export interface Verifier {
  /** Verifies one snapshot under a record, keeping the result as the one the run holds. */
  snapshot(snapshot: Snapshot, record: RequirementRecord, directory: string): Promise<VerifyResult>;
  /** Snapshots the working tree into the next verification directory and verifies it. */
  tree(record: RequirementRecord): Promise<Verification>;
  held(): HeldResult | null;
  /** The time to keep back for a final verification: the last one's, with room to spare. */
  /** `suiteMs` is how long the declared test checks took at the base, where that is known. */
  reserveMs(suiteMs?: number): number;
}

/** The run's verifier: every request names the base, the policy, the producer and the ledger so far. */
export function createVerifier(input: {
  readonly workspace: string;
  readonly base: string;
  readonly execution: ExecutionPolicy;
  readonly behaviorChange: "none" | "authorized";
  readonly evidence: EvidenceRecorder;
  readonly producer: Pick<
    Producer,
    "name" | "version" | "promptSha256" | "instructions" | "profile"
  >;
  readonly model: () => string;
  /** The user's command checks, run on the candidate under their authority; known after authoring. */
  readonly trusted?: () => readonly TrustedCheck[];
  /** Checks of the running application, fixed before the first edit. */
  readonly behavior?: () => readonly BehaviorCheckInput[];
  readonly signal?: AbortSignal | undefined;
}): Verifier {
  let held: HeldResult | null = null;
  let timedMs: number | null = null;
  let count = 0;
  const snapshot = async (candidate: Snapshot, record: RequirementRecord, directory: string) => {
    const began = Date.now();
    const result = await verify(
      {
        version: requestVersion,
        repository: input.workspace,
        base: { commit: input.base },
        candidate: { kind: "patch", path: candidate.path, sha256: candidate.sha256 },
        requirements: [...record.requirements],
        checks: [...(input.trusted?.() ?? [])],
        behavior: [...(input.behavior?.() ?? [])],
        policy: { behaviorChange: input.behaviorChange, execution: input.execution },
        artifacts: { directory },
        producer: {
          ...input.producer,
          model: input.model(),
          reportSha256: recordSha256(record),
          ...(await ledgerPrefix(input.evidence.ledgerPath)),
        },
      },
      { verifierVersion, ...(input.signal === undefined ? {} : { signal: input.signal }) },
    );
    timedMs = Date.now() - began;
    held = { patchSha256: candidate.sha256, recordSha256: recordSha256(record), result };
    return result;
  };
  return {
    snapshot,
    async tree(record) {
      count += 1;
      const verifications = join(input.evidence.directory, "verifications");
      await mkdir(verifications, { recursive: true, mode: 0o700 });
      // The verifier publishes a run only into a directory nothing else has written to, so the
      // candidate's patch is kept beside it.
      const directory = join(verifications, String(count));
      const taken = await snapshotWorkingTree(
        input.workspace,
        input.base,
        join(verifications, `${count}.patch`),
      );
      const digest = recordSha256(record);
      // The same patch under the same record is the same immutable input: its result stands.
      const same = held?.patchSha256 === taken.sha256 && held.recordSha256 === digest;
      const result = same && held !== null ? held.result : await snapshot(taken, record, directory);
      return {
        state: result.state,
        patchSha256: taken.sha256,
        recordSha256: digest,
        feedback: feedbackOf(result),
        reused: same,
        reasons: result.reasons,
        independenceMissing: onlyIndependenceMissing(result),
      };
    },
    held: () => held,
    reserveMs: (suiteMs = 0) => verificationReserveMs(timedMs, suiteMs),
  };
}

/** What a run the user authorized to change tested behavior says it changed, from the result. */
export function behaviorChangeNote(result: VerifyResult | null): string {
  const superseded = (result?.checks ?? []).flatMap((check) => check.tests?.superseded ?? []);
  return `The user authorized a change of tested behavior (--authorize-behavior-change); expectations it superseded: ${superseded.length === 0 ? "none" : superseded.join(", ")}.`;
}

/**
 * Whether the result is incomplete for nothing but independent evidence: every required
 * requirement satisfied or self-attested, nothing regressed, the policy met. The model can do
 * nothing more about that; the run says so instead of asking it to.
 */
function onlyIndependenceMissing(result: VerifyResult): boolean {
  const required = result.requirements.filter((one) => one.required);
  return (
    result.state === "incomplete" &&
    required.some((one) => one.witness === "self-attested") &&
    required.every(
      (one) =>
        one.status === "satisfied" ||
        (one.status === "unverified" && one.witness === "self-attested"),
    ) &&
    result.regression.status === "none" &&
    result.execution.policyMet
  );
}
