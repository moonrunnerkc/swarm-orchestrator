import { describe, expect, it } from "vitest";
import type { Post } from "../agent/model.ts";
import { ollamaChat, thinkingFor } from "./ollama-chat.ts";

const turn = { maxTokens: 100 };
const hangUp = () => Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
const refused = () => Object.assign(new AggregateError([], ""), { code: "ECONNREFUSED" });
const answered = {
  status: 200,
  text: JSON.stringify({
    message: { content: "```bash\nls\n```" },
    prompt_eval_count: 10,
    eval_count: 5,
    done_reason: "stop",
  }),
};

function client(outcomes: readonly (Error | typeof answered)[]) {
  let calls = 0;
  const post: Post = async () => {
    const next = outcomes[calls] ?? outcomes.at(-1);
    calls += 1;
    if (next instanceof Error) throw next;
    if (next === undefined) throw new Error("no outcome scripted");
    return next;
  };
  const chat = ollamaChat({
    base: "http://localhost:11434",
    model: "q",
    contextTokens: 8192,
    post,
  });
  return { chat, calls: () => calls };
}

describe("Ollama's native chat", () => {
  it("sends a turn again after the connection dropped mid-turn, and counts the retry", async () => {
    const { chat, calls } = client([hangUp(), answered]);
    const reply = await chat.complete([{ role: "user", content: "go" }], turn);
    expect(reply).toMatchObject({ content: "```bash\nls\n```", retries: 1 });
    expect(calls()).toBe(2);
  });

  it("reads a native tool call the runtime took out of the text as the reply", async () => {
    const called = (name: string, given: Record<string, unknown>) => ({
      status: 200,
      text: JSON.stringify({
        message: { content: "", tool_calls: [{ function: { name, arguments: given } }] },
        done_reason: "stop",
      }),
    });
    const shell = client([called("bash", { command: "ls -la" })]);
    expect((await shell.chat.complete([], turn)).content).toBe("```bash\nls -la\n```");
    // Any other call is shown as made: it follows no reply form, and the model is told so.
    const other = client([called("write_file", { path: "a.ts", content: "x" })]);
    expect((await other.chat.complete([], turn)).content).toBe(
      'write_file {"path":"a.ts","content":"x"}',
    );
  });

  it("takes output the runtime could not read as a tool call for a reply in no form, not an endpoint failure", async () => {
    const error = "invalid Inkling2 tool call: invalid character '}' after top-level value";
    const { chat } = client([{ status: 200, text: JSON.stringify({ error }) }]);
    const reply = await chat.complete([], turn);
    expect(reply.content).toBe(`(the runtime could not read this reply: ${error})`);
    // The runtime's parser fails in other words too: what marks it is a reply already begun.
    const xml = "XML syntax error on line 68: element <function> closed by </parameter>";
    const begun = client([
      {
        status: 200,
        text: `${JSON.stringify({ message: { thinking: "Edit the file." } })}\n${JSON.stringify({ error: xml })}\n`,
      },
    ]);
    expect((await begun.chat.complete([], turn)).content).toBe(
      `(the runtime could not read this reply: ${xml})`,
    );
    const unsent = client([{ status: 500, text: JSON.stringify({ error: xml }) }]);
    expect((await unsent.chat.complete([], turn)).content).toContain("could not read this reply");
    const failed = client([{ status: 200, text: JSON.stringify({ error: "model not found" }) }]);
    await expect(failed.chat.complete([], turn)).rejects.toThrow("model not found");
  });

  it("says how to start Ollama when it went away during a turn", async () => {
    const { chat, calls } = client([hangUp(), refused()]);
    await expect(chat.complete([], turn)).rejects.toThrow(
      "Ollama is not answering at http://localhost:11434: start it with `ollama serve` (or open the Ollama app), then run again",
    );
    expect(calls()).toBe(2);
    const again = client([hangUp(), refused()]);
    await expect(again.chat.complete([], turn)).rejects.toMatchObject({ retries: 1 });
  });

  it("stops on the third dropped connection in a row with the step to take", async () => {
    const { chat, calls } = client([hangUp()]);
    await expect(chat.complete([], turn)).rejects.toThrow(
      "Ollama dropped the connection at http://localhost:11434 (socket hang up, three attempts in a row): check that `ollama serve` is running and that q loads (`ollama run q`), then run again",
    );
    expect(calls()).toBe(3);
  });

  it("returns a reply that outlasted the time limit as cut off, without sending it again", async () => {
    let calls = 0;
    const post: Post = (_url, _headers, _body, { signal }) => {
      calls += 1;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
    };
    const chat = ollamaChat({
      base: "http://localhost:11434",
      model: "q",
      contextTokens: 8192,
      post,
      timeoutMs: 20,
    });
    expect(await chat.complete([], turn)).toMatchObject({
      content: "",
      truncated: true,
      overranMs: 20,
      retries: 0,
    });
    expect(calls).toBe(1);
  });

  it("stops the run on a reply that is not JSON instead of crashing it", async () => {
    const { chat } = client([{ status: 200, text: "<html>proxy error</html>" }]);
    await expect(chat.complete([], turn)).rejects.toThrow(
      "the reply is not an Ollama chat response: <html>proxy error</html>",
    );
    await expect(chat.complete([], turn)).rejects.toMatchObject({ name: "ModelError" });
  });

  const line = (content: string, rest: object = {}) =>
    `${JSON.stringify({ message: { content }, ...rest })}\n`;

  it("reads a streamed reply: its text, its reasoning, and the runtime's counts from the last line", async () => {
    const text = [
      `${JSON.stringify({ message: { thinking: "one command" } })}\n`,
      line("```bash\n"),
      line("ls\n```"),
      line("", { done_reason: "stop", prompt_eval_count: 12, eval_count: 7, eval_duration: 2e9 }),
    ].join("");
    const { chat } = client([{ status: 200, text }]);
    expect(await chat.complete([], turn)).toMatchObject({
      content: "```bash\nls\n```",
      reasoning: "one command",
      inputTokens: 12,
      outputTokens: 7,
      outputMs: 2000,
      truncated: false,
    });
  });

  it("reads a stream whose pieces end mid-line, each line once", async () => {
    const whole = `${line("```bash\nls")}${line("\n```\n")}`;
    const seen: string[] = [];
    const post: Post = async (_url, _headers, _body, { enough }) => {
      // Cut inside a line: the reader holds the part until the rest of it arrives.
      for (const piece of [whole.slice(0, 20), whole.slice(20, 55), whole.slice(55)])
        enough?.(piece);
      return { status: 200, text: whole };
    };
    const chat = ollamaChat({ base: "http://x", model: "q", contextTokens: 8192, post });
    const until = (content: string) => seen.push(content) < 0;
    expect((await chat.complete([], { ...turn, until })).content).toBe("```bash\nls\n```");
    expect(seen.at(-1)).toBe("```bash\nls\n```\n");
    expect(new Set(seen).size).toBeLessThanOrEqual(3);
  });

  it("ends the exchange once the caller has all it reads, and reports no count it did not get", async () => {
    const chunks = [line("```bash\nls\n```\n"), line("\n```bash\n"), line("rm -rf src\n```")];
    let sent = 0;
    const post: Post = async (_url, _headers, _body, { enough }) => {
      let text = "";
      for (const chunk of chunks) {
        text += chunk;
        sent += 1;
        if (enough?.(chunk) === true) break;
      }
      return { status: 200, text };
    };
    const chat = ollamaChat({ base: "http://x", model: "q", contextTokens: 8192, post });
    const reply = await chat.complete([], {
      ...turn,
      until: (content) => content.includes("\n\n```"),
    });
    expect(sent).toBe(2);
    expect(reply).toMatchObject({ inputTokens: null, outputTokens: null, truncated: false });
    expect(reply.content).toBe("```bash\nls\n```\n\n```bash");
  });

  it("pins the context, the sampling, the seed and the thinking on every request, and says so", async () => {
    const bodies: Record<string, unknown>[] = [];
    const post: Post = async (_url, _headers, body) => {
      bodies.push(JSON.parse(body));
      return answered;
    };
    const chat = ollamaChat({
      base: "http://x",
      model: "q",
      digest: "abc",
      contextTokens: 65_536,
      think: "minimal",
      post,
    });
    const schema = { type: "object" };
    await chat.complete([], { ...turn, schema });
    await chat.complete([], { ...turn, sampled: true });
    await chat.complete([], { ...turn, sampled: true, seed: 9 });
    await chat.complete([], { ...turn, seed: 9 });
    // A sampled turn takes the seed it is given; a turn at temperature 0 keeps the pinned one.
    expect(bodies[2]).toMatchObject({ options: { temperature: 0.7, seed: 9 } });
    expect(bodies[3]).toMatchObject({ options: { temperature: 0, seed: 0 } });
    expect(bodies[0]).toMatchObject({
      stream: true,
      think: "minimal",
      format: schema,
      options: { num_ctx: 65_536, num_predict: 100, temperature: 0, top_p: 1, seed: 0 },
    });
    expect(bodies[1]).toMatchObject({ options: { temperature: 0.7, seed: 0 } });
    expect(bodies[1]).not.toHaveProperty("format");
    // The reply forms are declared as tools, so a native call arrives whole; a draft is text.
    const tools = (bodies[1]?.tools ?? []) as { function: { name: string } }[];
    expect(tools.map((one) => one.function.name)).toEqual(["bash", "edit", "write"]);
    expect(bodies[0]).not.toHaveProperty("tools");
    expect(chat.pins).toEqual({
      digest: "abc",
      num_ctx: 65_536,
      temperature: 0,
      top_p: 1,
      seed: 0,
      think: "minimal",
      thinkSchema: "minimal",
    });
  });

  it("stops the run on an error the server streams in place of a reply", async () => {
    const { chat } = client([{ status: 200, text: '{"error":"model failed to load"}\n' }]);
    await expect(chat.complete([], turn)).rejects.toThrow("model failed to load");
  });

  it("asks for thinking only of a model that declares a minimal level", () => {
    expect(thinkingFor([false, "none", "minimal", "low", "high"])).toBe("minimal");
    // Told off, such a model stops reasoning and never commits to a change: it is asked for low.
    expect(thinkingFor([false, "off", "low", "high"])).toBe("low");
    expect(thinkingFor([false, "high"])).toBe(false);
  });

  it("drafts a reply held to a schema without deliberating, at any level above minimal", async () => {
    const levels: unknown[] = [];
    const post: Post = async (_url, _headers, body) => {
      levels.push(JSON.parse(body).think);
      return {
        status: 200,
        text: `${JSON.stringify({ message: { content: "{}" }, done: true })}\n`,
      };
    };
    const schema = { type: "object" };
    const one = { base: "http://x", model: "q", contextTokens: 8192, post };
    const low = ollamaChat({ ...one, think: "low" });
    await low.complete([], turn);
    await low.complete([], { ...turn, schema });
    await ollamaChat({ ...one, think: "minimal" }).complete([], { ...turn, schema });
    // So with a turn asked to act without reasoning, after one the reasoning took whole.
    await low.complete([], { ...turn, plain: true });
    expect(levels).toEqual(["low", false, "minimal", false]);
    expect(low.pins).toMatchObject({ think: "low", thinkSchema: false });
    expect(thinkingFor(undefined)).toBe(false);
  });
});
