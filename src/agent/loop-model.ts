import type { EvidenceRecorder } from "../evidence/session.ts";
import { estimateTokens } from "./context.ts";
import type { Usage } from "./loop-types.ts";
import { type Message, type ModelClient, ModelError, type Reply } from "./model.ts";
import { firstBlockEnd, readReply } from "./prompt.ts";
import { withTurn } from "./usage.ts";

export type ModelTurn =
  | {
      readonly kind: "reply";
      readonly reply: Reply;
      readonly read: ReturnType<typeof readReply>;
      readonly usage: Usage;
    }
  | { readonly kind: "error"; readonly message: string; readonly usage: Usage };

/** One model call, its usage added, and its reply on the ledger before anything acts on it. */
export async function callModel(input: {
  readonly model: ModelClient;
  readonly messages: readonly Message[];
  readonly maxTokens: number;
  readonly sampled: boolean;
  readonly plain: boolean;
  readonly prompt: number;
  readonly step: number;
  readonly usage: Usage;
  readonly evidence: EvidenceRecorder;
  readonly signal?: AbortSignal | undefined;
}): Promise<ModelTurn> {
  let reply: Reply;
  try {
    reply = await input.model.complete(input.messages, {
      signal: input.signal,
      maxTokens: input.maxTokens,
      sampled: input.sampled,
      plain: input.plain,
      // A new seed each turn: under one, sampled replies to like requests come out alike.
      seed: input.step,
      // A reply's first block is the turn: what a model writes after it is never generated.
      until: (content) => firstBlockEnd(content) !== null,
    });
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    await input.evidence.record({
      type: "model-error",
      actor: "harness",
      provenance: ["tool-output"],
      payload: { step: input.step, error: error.message },
    });
    const usage = { ...input.usage, retries: input.usage.retries + error.retries };
    return { kind: "error", message: error.message, usage };
  }
  const usage = withTurn(input.usage, reply, input.prompt);
  const read = readReply(reply.content, reply.reasoning);
  await input.evidence.record({
    type: "model-call",
    actor: input.model.model,
    provenance: ["model"],
    payload: {
      step: input.step,
      reply: reply.content,
      ...(reply.reasoning === undefined ? {} : { reasoning: reply.reasoning }),
      ...(read.fromReasoning ? { replyFromReasoning: true } : {}),
      inputTokens: reply.inputTokens ?? input.prompt,
      outputTokens: reply.outputTokens ?? estimateTokens(reply.content),
      estimated: reply.inputTokens === null || reply.outputTokens === null,
      inferenceMs: reply.inferenceMs,
      retries: reply.retries,
    },
  });
  return { kind: "reply", reply, read, usage };
}

/** Why a reply stopped short, in words the model can act on. */
export function cutNote(reply: Reply, turnTokens: number): string {
  if (reply.overranMs !== undefined) {
    return ` (it was still being written after ${Math.round(reply.overranMs / 1000)} s and none of it arrived; send a shorter reply, one small edit or command)`;
  }
  return reply.truncated ? ` (it was cut off at ${turnTokens} tokens)` : "";
}
