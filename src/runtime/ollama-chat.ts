import { z } from "zod";
import {
  type Message,
  type ModelClient,
  ModelError,
  nodePost,
  overrun,
  type Post,
  sampledTemperature,
} from "../agent/model.ts";

/** What every request pins beside the context size, so the same run can be asked for again. */
const sampling = { temperature: 0, top_p: 1, seed: 0 } as const;

/**
 * The thinking a model is asked for: off, except for a model that declares a `minimal` level.
 * Such a model still reasons with thinking off, unseen and at more tokens than `minimal` costs,
 * and a turn that was all reasoning comes back empty; at `minimal` the reasoning is short and
 * arrives beside the reply. A model whose lowest level is `low` or more stops when told off.
 */
export const thinkingFor = (declared: readonly (string | boolean)[] | undefined): string | false =>
  declared?.includes("minimal") === true ? "minimal" : false;

const chunkSchema = z.object({
  message: z.object({ content: z.string().optional(), thinking: z.string().optional() }).optional(),
  error: z.string().optional(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
  total_duration: z.number().optional(),
  eval_duration: z.number().optional(),
  prompt_eval_duration: z.number().optional(),
});
type Chunk = z.infer<typeof chunkSchema>;

/** A streamed reply so far: its text, its reasoning, and the last whole line, which ends it. */
function readStream(text: string): {
  readonly content: string;
  readonly thinking: string;
  readonly last: Chunk | null;
} {
  let content = "";
  let thinking = "";
  let last: Chunk | null = null;
  for (const line of text.split("\n")) {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      // The line still arriving, or the blank after the last.
      continue;
    }
    const chunk = chunkSchema.safeParse(json);
    if (!chunk.success) continue;
    last = chunk.data;
    content += chunk.data.message?.content ?? "";
    thinking += chunk.data.message?.thinking ?? "";
  }
  return { content, thinking, last };
}

const ms = (nanoseconds: number | undefined) =>
  nanoseconds === undefined ? null : Math.round(nanoseconds / 1e6);

/**
 * Ollama's own chat API, which takes the context size, the thinking setting, a seed and a JSON
 * schema; its OpenAI-compatible endpoint takes none of the first three. The reply is streamed,
 * so a turn can be ended as soon as it holds what the caller reads. Counts and durations come
 * from the runtime where the reply ran to its end.
 */
export function ollamaChat(options: {
  readonly base: string;
  readonly model: string;
  /** The runtime's digest of the weights, recorded with the pins. */
  readonly digest?: string;
  readonly contextTokens: number;
  readonly think?: string | false;
  /** How long Ollama keeps the model loaded after a turn; "0" unloads it at once. */
  readonly keepAlive?: string;
  readonly post?: Post;
  readonly timeoutMs?: number;
}): ModelClient {
  const send = options.post ?? nodePost;
  const url = `${options.base}/api/chat`;
  const think = options.think ?? false;
  return {
    model: options.model,
    pins: {
      ...(options.digest === undefined ? {} : { digest: options.digest }),
      num_ctx: options.contextTokens,
      ...sampling,
      think,
    },
    async complete(messages: readonly Message[], { signal, maxTokens, sampled, until, schema }) {
      const body = JSON.stringify({
        model: options.model,
        messages,
        stream: true,
        think,
        keep_alive: options.keepAlive ?? "10m",
        ...(schema === undefined ? {} : { format: schema }),
        options: {
          ...sampling,
          num_ctx: options.contextTokens,
          num_predict: maxTokens,
          temperature: sampled === true ? sampledTemperature : sampling.temperature,
        },
      });
      let response: { readonly status: number; readonly text: string } | null = null;
      let retries = 0;
      let ended = false;
      // A connection dropped mid-turn is sent again: Ollama may be restarting. One that is gone
      // refuses the next attempt, which names the step to take.
      while (response === null) {
        const limit = options.timeoutMs ?? 900_000;
        const timeout = AbortSignal.timeout(limit);
        try {
          response = await send(url, { "content-type": "application/json" }, body, {
            signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
            ...(until === undefined
              ? {}
              : {
                  enough: (text: string) => {
                    ended = until(readStream(text).content);
                    return ended;
                  },
                }),
          });
        } catch (error) {
          if (signal?.aborted) throw error;
          if (timeout.aborted) return overrun(limit, retries);
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ECONNREFUSED") {
            throw new ModelError(
              `Ollama is not answering at ${options.base}: start it with \`ollama serve\` (or open the Ollama app), then run again`,
              retries,
            );
          }
          if (retries === 2) {
            const problem = (error instanceof Error && error.message) || code || String(error);
            throw new ModelError(
              `Ollama dropped the connection at ${options.base} (${problem}, three attempts in a row): check that \`ollama serve\` is running and that ${options.model} loads (\`ollama run ${options.model}\`), then run again`,
              retries,
            );
          }
          retries += 1;
        }
      }
      const read = readStream(response.text);
      if (response.status !== 200 || read.last?.error !== undefined)
        throw new ModelError(
          `HTTP ${response.status} from ${url}: ${(read.last?.error ?? response.text).slice(0, 300)}`,
          retries,
        );
      if (read.last === null)
        throw new ModelError(
          `the reply is not an Ollama chat response: ${response.text.slice(0, 300)}`,
          retries,
        );
      const reasoning = read.thinking.trim();
      // A turn ended early never reaches the line that carries the runtime's counts.
      const last = ended ? {} : read.last;
      return {
        content: read.content.replace(/<think>[\s\S]*?<\/think>/g, "").trim(),
        ...(reasoning.length > 0 ? { reasoning } : {}),
        inputTokens: last.prompt_eval_count ?? null,
        outputTokens: last.eval_count ?? null,
        inferenceMs: ms(last.total_duration),
        outputMs: ms(last.eval_duration),
        prefillMs: ms(last.prompt_eval_duration),
        retries,
        truncated: last.done_reason === "length",
      };
    },
  };
}
