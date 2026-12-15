import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { z } from "zod";

export interface Message {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface Reply {
  readonly content: string;
  /** What the server's reasoning parser moved out of the content, where it moved anything. */
  readonly reasoning?: string;
  /** Prompt tokens the runtime reported for this turn, or null where it reported none. */
  readonly inputTokens: number | null;
  /** Completion tokens the runtime reported, or null where it reported none. */
  readonly outputTokens: number | null;
  /** Time the runtime spent on the turn, where it reported it; otherwise null. */
  readonly inferenceMs: number | null;
  /** Of that, the time spent generating output, where reported: the basis of a speed. */
  readonly outputMs?: number | null;
  /** Of that, the time spent reading the prompt (what a prompt cache saves), where reported. */
  readonly prefillMs?: number | null;
  /** Requests sent again after a transient failure before this reply came. */
  readonly retries: number;
  /** The endpoint stopped at the turn's completion cap. */
  readonly truncated: boolean;
  /** The reply was still being written after this long, and none of it arrived. */
  readonly overranMs?: number;
}

/**
 * A reply that outlasted the request's time limit. Requests are sent at temperature 0, so the
 * same request again would wait as long for the same reply: the loop asks for a shorter one.
 */
export const overrun = (ms: number, retries: number): Reply => ({
  content: "",
  inputTokens: null,
  outputTokens: null,
  inferenceMs: ms,
  retries,
  truncated: true,
  overranMs: ms,
});

/** The temperature of a reply asked for after an exact repeat. */
export const sampledTemperature = 0.7;

interface TurnOptions {
  readonly signal?: AbortSignal | undefined;
  /** The completion cap for this turn, sent as max_tokens. */
  readonly maxTokens: number;
  /** Sample this reply: at temperature 0 a model that just repeated itself does so again. */
  readonly sampled?: boolean;
  /** The seed of a sampled reply: under one seed, sampling a like request draws a like reply. */
  readonly seed?: number;
  /** Reply without reasoning first: asked after a turn the reasoning took whole and left empty. */
  readonly plain?: boolean;
  /** End the turn once the reply so far holds all the caller reads; a client that streams asks it. */
  readonly until?: (content: string) => boolean;
  /** A JSON schema the reply must satisfy, enforced by the runtime where it can. */
  readonly schema?: Readonly<Record<string, unknown>>;
}

export interface ModelClient {
  readonly model: string;
  /** What the client pins on every request (weights, context, sampling), for the evidence. */
  readonly pins?: Readonly<Record<string, string | number | boolean>>;
  complete(messages: readonly Message[], options: TurnOptions): Promise<Reply>;
}

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
          // vLLM and Rapid-MLX name it reasoning_content; Ollama's /v1 and others, reasoning.
          reasoning_content: z.string().nullable().optional(),
          reasoning: z.string().nullable().optional(),
        }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().nonnegative(),
      completion_tokens: z.number().nonnegative(),
    })
    .optional(),
});

/** The endpoint failed for good: the run stops, and the verifier judges the tree as it is. */
export class ModelError extends Error {
  /** Requests the client sent again during the turn that failed. */
  readonly retries: number;
  constructor(detail: string, retries = 0) {
    super(`the model endpoint failed: ${detail}`);
    this.name = "ModelError";
    this.retries = retries;
  }
}

/** Reasoning some local models print before the answer; it is not the answer. */
const thinking = /<think>[\s\S]*?<\/think>/g;

/** One HTTP exchange: what came back, or a thrown error where nothing did. */
export type Post = (
  url: string,
  headers: Record<string, string>,
  body: string,
  options: {
    readonly signal: AbortSignal;
    /** Given each piece of the body as it arrives: true ends the exchange with what has come. */
    readonly enough?: (piece: string) => boolean;
  },
) => Promise<{ readonly status: number; readonly text: string }>;

/**
 * POST over node:http(s) with no deadline but the caller's signal. Not fetch: an endpoint that
 * answers without streaming sends its headers only when generation ends, and fetch's built-in
 * five-minute headers timeout cut long turns off before the client's own timeout.
 */
export const nodePost: Post = (url, headers, body, { signal, enough }) =>
  new Promise((settle, fail) => {
    const send = url.startsWith("https:") ? httpsRequest : httpRequest;
    const outgoing = send(url, { method: "POST", headers, signal }, (response) => {
      const chunks: Buffer[] = [];
      const pieces = new TextDecoder();
      const done = () =>
        settle({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") });
      response.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        if (enough?.(pieces.decode(chunk, { stream: true })) !== true) return;
        // Closing the connection is what tells the server to stop generating.
        done();
        outgoing.destroy();
      });
      response.on("end", done);
      response.on("error", fail);
    });
    outgoing.on("error", fail);
    outgoing.end(body);
  });

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Chat completions over any OpenAI-compatible endpoint (Ollama, vLLM, MLX servers, hosted
 * APIs), at temperature 0. A refused connection or a 4xx other than 429 fails at once; other
 * network failures and 5xx answers fail on the third in a row; 429 waits and retries.
 */
export function openAiCompatible(options: {
  readonly endpoint: string;
  readonly model: string;
  readonly apiKey: string | null;
  readonly timeoutMs?: number;
  readonly post?: Post;
  readonly sleep?: (ms: number) => Promise<void>;
}): ModelClient {
  const send = options.post ?? nodePost;
  const sleep = options.sleep ?? pause;
  const url = `${options.endpoint.replace(/\/+$/, "")}/chat/completions`;
  return {
    model: options.model,
    async complete(messages, { signal, maxTokens, sampled, seed, schema }) {
      let lastProblem = "";
      let failures = 0;
      let waits = 0;
      while (failures < 3) {
        const limit = options.timeoutMs ?? 600_000;
        const timeout = AbortSignal.timeout(limit);
        let response: { readonly status: number; readonly text: string };
        try {
          response = await send(
            url,
            {
              "content-type": "application/json",
              ...(options.apiKey === null ? {} : { authorization: `Bearer ${options.apiKey}` }),
            },
            JSON.stringify({
              model: options.model,
              messages,
              temperature: sampled === true ? sampledTemperature : 0,
              ...(sampled === true && seed !== undefined ? { seed } : {}),
              stream: false,
              max_tokens: maxTokens,
              ...(schema === undefined
                ? {}
                : {
                    response_format: {
                      type: "json_schema",
                      json_schema: { name: "reply", strict: true, schema },
                    },
                  }),
            }),
            { signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]) },
          );
        } catch (error) {
          if (signal?.aborted) throw error;
          if (timeout.aborted) return overrun(limit, failures + waits);
          const code = (error as NodeJS.ErrnoException).code;
          // A refused connection to localhost arrives as an AggregateError with no message.
          const problem = (error instanceof Error && error.message) || code || String(error);
          if (code === "ECONNREFUSED") {
            throw new ModelError(
              `connection refused at ${url}: start the server that serves ${options.model}, or name a running one with --endpoint, then run again`,
              failures + waits,
            );
          }
          lastProblem = problem;
          failures += 1;
          continue;
        }
        const { status, text } = response;
        if (status === 429 && waits < 6) {
          waits += 1;
          await sleep(Math.min(60_000, 2 ** waits * 1000));
          continue;
        }
        if (status >= 500) {
          lastProblem = `HTTP ${status}: ${text.slice(0, 300)}`;
          failures += 1;
          continue;
        }
        if (status < 200 || status >= 300)
          throw new ModelError(`HTTP ${status}: ${text.slice(0, 300)}`, failures + waits);
        let parsed: z.infer<typeof responseSchema>;
        try {
          parsed = responseSchema.parse(JSON.parse(text));
        } catch {
          throw new ModelError(
            `the response is not a chat completion: ${text.slice(0, 300)}`,
            failures + waits,
          );
        }
        const usage = parsed.usage;
        const message = parsed.choices[0]?.message;
        const reasoning = (message?.reasoning_content ?? message?.reasoning ?? "").trim();
        return {
          content: (message?.content ?? "").replace(thinking, "").trim(),
          ...(reasoning.length > 0 ? { reasoning } : {}),
          inputTokens: usage?.prompt_tokens ?? null,
          outputTokens: usage?.completion_tokens ?? null,
          inferenceMs: null,
          retries: failures + waits,
          truncated: parsed.choices[0]?.finish_reason === "length",
        };
      }
      throw new ModelError(
        `${lastProblem} (three attempts in a row): check that the server at ${options.endpoint.replace(/\/+$/, "")} serves ${options.model}, then run again`,
        failures - 1 + waits,
      );
    },
  };
}

/** One reply of a drafting call: its text, or its reasoning where it wrote nothing else, and its tokens. */
export async function drafted(
  model: ModelClient,
  messages: readonly Message[],
  options: Parameters<ModelClient["complete"]>[1],
): Promise<{ readonly content: string } & Record<"inputTokens" | "outputTokens", number>> {
  const reply = await model.complete(messages, options);
  const content = reply.content.trim().length > 0 ? reply.content : (reply.reasoning ?? "");
  const estimate = (text: string) => Math.ceil(text.length / 4);
  return {
    content,
    inputTokens: reply.inputTokens ?? estimate(messages.map((one) => one.content).join("")),
    outputTokens: reply.outputTokens ?? estimate(content),
  };
}
