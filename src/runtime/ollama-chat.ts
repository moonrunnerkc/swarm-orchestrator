import { z } from "zod";
import {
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
 * The thinking a model is asked for: the lowest level it declares that reasons, `minimal` or
 * else `low`, and off for a model that declares neither. A model that declares `minimal` still
 * reasons with thinking off, unseen and at more tokens, and a turn that was all reasoning comes
 * back empty. One whose lowest is `low` does stop when told off, and then only acts: in a tree
 * it has to understand it probes turn after turn and never commits to a change.
 */
export const thinkingFor = (declared: readonly (string | boolean)[] | undefined): string | false =>
  declared?.includes("minimal") === true
    ? "minimal"
    : declared?.includes("low") === true
      ? "low"
      : false;

/** The level above `minimal`, for a turn whose reply the runtime dropped at it. */
export const thinkingAgainFor = (
  declared: readonly (string | boolean)[] | undefined,
): { readonly thinkAgain?: string } =>
  declared?.includes("minimal") === true && declared.includes("low") ? { thinkAgain: "low" } : {};

const chunkSchema = z.object({
  message: z
    .object({
      content: z.string().optional(),
      thinking: z.string().optional(),
      tool_calls: z
        .array(
          z.object({
            function: z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()) }),
          }),
        )
        .optional(),
    })
    .optional(),
  error: z.string().optional(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
  total_duration: z.number().optional(),
  eval_duration: z.number().optional(),
  prompt_eval_duration: z.number().optional(),
});
type Chunk = z.infer<typeof chunkSchema>;
type Call = NonNullable<NonNullable<Chunk["message"]>["tool_calls"]>[number];

/**
 * A native tool call as the text the reply forms are read from. The runtime takes a call out of
 * the reply's text even where no tool was offered, so the turn would otherwise read as empty. A
 * call that carries one shell command is that command's bash block, and one named for an edit
 * form that carries the block's text, its file on the first line, is that block; any other is
 * shown as it was made, which follows no reply form, so the model is told the forms and sees
 * what it sent.
 */
function callText(call: Call): string {
  const { name, arguments: given } = call.function;
  const only = Object.keys(given).length === 1 ? Object.values(given)[0] : undefined;
  const fence = (form: string, body: string) => {
    const ticks = body.includes("```") ? "````" : "```";
    return `${ticks}${form}\n${body}\n${ticks}`;
  };
  if (typeof only === "string" && ("command" in given || "cmd" in given))
    return fence("bash", only);
  if (typeof only === "string" && (name === "edit" || name === "write")) {
    const [path = "", ...rest] = only.split("\n");
    if (/^\S+$/.test(path) && rest.length > 0) return fence(`${name} ${path}`, rest.join("\n"));
  }
  return `${name} ${JSON.stringify(given)}`;
}

/** A streamed reply so far: its text, its reasoning, and the last whole line, which ends it. */
function readStream(text: string): {
  readonly content: string;
  readonly thinking: string;
  readonly calls: readonly Call[];
  readonly last: Chunk | null;
} {
  let content = "";
  let thinking = "";
  const calls: Call[] = [];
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
    calls.push(...(chunk.data.message?.tool_calls ?? []));
  }
  return { content, thinking, calls, last };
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
  /**
   * The level a turn is sent at once more when the runtime generated a reply and passed on
   * none of it, which it does to some replies at a model's lowest level.
   */
  readonly thinkAgain?: string;
  /** How long Ollama keeps the model loaded after a turn; "0" unloads it at once. */
  readonly keepAlive?: string;
  readonly post?: Post;
  readonly timeoutMs?: number;
}): ModelClient {
  const send = options.post ?? nodePost;
  const url = `${options.base}/api/chat`;
  const think = options.think ?? false;
  const again = options.thinkAgain;
  const once: (
    level: string | false,
    ...turn: Parameters<ModelClient["complete"]>
  ) => ReturnType<ModelClient["complete"]> = async (
    level,
    messages,
    { signal, maxTokens, sampled, seed, until, schema },
  ) => {
    const body = JSON.stringify({
      model: options.model,
      messages,
      stream: true,
      think: level,
      keep_alive: options.keepAlive ?? "10m",
      ...(schema === undefined ? {} : { format: schema }),
      options: {
        ...sampling,
        num_ctx: options.contextTokens,
        num_predict: maxTokens,
        temperature: sampled === true ? sampledTemperature : sampling.temperature,
        seed: sampled === true ? (seed ?? sampling.seed) : sampling.seed,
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
    // The runtime could not read the model's output as the tool call it took it for: a reply
    // in no form, which the model is told, and not a failure of the endpoint. It says so in
    // more than one way, so an error that ends a reply already under way is read the same.
    const begun = read.content.length + read.thinking.length > 0;
    const error = read.last?.error;
    // Its parser's own words mark it under any status: it answers 500 where nothing was sent.
    const parser = /tool call|XML syntax error/i.test(error ?? "");
    const unread = error !== undefined && (parser || (response.status === 200 && begun));
    if (unread)
      return {
        content: `(the runtime could not read this reply: ${read.last?.error})`,
        inputTokens: null,
        outputTokens: null,
        inferenceMs: null,
        outputMs: null,
        prefillMs: null,
        retries,
        truncated: false,
      };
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
    const text = read.content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    return {
      content: text.length > 0 ? text : read.calls.map(callText).join("\n\n"),
      ...(reasoning.length > 0 ? { reasoning } : {}),
      inputTokens: last.prompt_eval_count ?? null,
      outputTokens: last.eval_count ?? null,
      inferenceMs: ms(last.total_duration),
      outputMs: ms(last.eval_duration),
      prefillMs: ms(last.prompt_eval_duration),
      retries,
      truncated: last.done_reason === "length",
    };
  };
  return {
    model: options.model,
    pins: {
      ...(options.digest === undefined ? {} : { digest: options.digest }),
      num_ctx: options.contextTokens,
      ...sampling,
      think,
      thinkSchema: think === "minimal" ? think : false,
      ...(again === undefined ? {} : { thinkAgain: again }),
    },
    async complete(messages, turn) {
      // A reply held to a schema is drafted, not deliberated: above `minimal` the reasoning can
      // take the whole turn before the first brace, and the draft never arrives.
      const drafted = turn.schema !== undefined && think !== "minimal";
      const first = await once(drafted ? false : think, messages, turn);
      const swallowed = first.content.length === 0 && (first.outputTokens ?? 0) > 0;
      if (again === undefined || !swallowed) return first;
      const second = await once(again, messages, turn);
      return { ...second, retries: first.retries + second.retries + 1 };
    },
  };
}
