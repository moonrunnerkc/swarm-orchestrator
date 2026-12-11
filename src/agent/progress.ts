import { createHash } from "node:crypto";

/** Turns in a row without progress after which the model is told, and after which the run ends. */
export const nudgeAt = 4;
export const stopAt = 6;

export interface Stall {
  /** Turns in a row that made no progress. */
  readonly turns: number;
  /** What every turn of the stall was, where they were all one thing; null where they differ. */
  readonly only: string | null;
  /** What the latest of them was, for the reason the run gives. */
  readonly last: string;
}

/** A turn's signature: the state it left, and what it showed where that can still be news. */
export const signatureOf = (...parts: readonly string[]) =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex");

/**
 * The one measure of whether a run is getting anywhere. Every turn leaves a signature (the
 * working tree, the requirement record, every check's and the verifier's result, and whatever
 * the turn showed that could still be news); a turn whose signature the run has already had
 * made no progress, and neither did a reply that attempted nothing. One count of such turns in a
 * row covers a repeated command, a reread, a quiet turn, a tree flipped back to an earlier
 * state, a requirements block or a completion sent again, and replies in no form.
 */
export function progress(): {
  /** A state the run has had: reaching it again is no progress. */
  seed(signature: string): void;
  /** Counts one turn; `signature` is null for a reply that attempted nothing. */
  turn(signature: string | null, what: string): Stall;
} {
  const seen = new Set<string>();
  let turns = 0;
  let kinds = new Set<string>();
  return {
    seed: (signature) => {
      seen.add(signature);
    },
    turn(signature, what) {
      if (signature !== null && !seen.has(signature)) {
        seen.add(signature);
        turns = 0;
        kinds = new Set();
        return { turns, only: null, last: what };
      }
      turns += 1;
      kinds.add(what);
      return { turns, only: kinds.size === 1 ? what : null, last: what };
    },
  };
}
