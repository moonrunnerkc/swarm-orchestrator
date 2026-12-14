/**
 * The reply forms declared to Ollama as tools. A model that reasons writes a native call
 * whether or not a tool was offered, and with none declared the runtime passes on nothing or
 * fails to parse it. A call is a carrier only: it becomes the fenced block the reply forms are
 * read from, which goes through the same chokepoint as any other.
 */

const text = (description: string) => ({ type: "string", description });

const tool = (name: string, description: string, properties: Record<string, unknown>) => ({
  type: "function",
  function: {
    name,
    description,
    parameters: { type: "object", properties, required: Object.keys(properties) },
  },
});

export const replyTools = [
  tool("bash", "Run one shell command in the repository.", { command: text("The command.") }),
  tool("edit", "Replace one passage of one file.", {
    path: text("The file, relative to the repository."),
    search: text("The passage to replace, exactly as the file has it."),
    replace: text("What takes its place."),
  }),
  tool("write", "Create one file, or replace all of it.", {
    path: text("The file, relative to the repository."),
    content: text("The whole text of the file."),
  }),
];

type NativeCall = { function: { name: string; arguments: Record<string, unknown> } };

const fence = (form: string, body: string) => {
  const ticks = body.includes("```") ? "````" : "```";
  return `${ticks}${form}\n${body}\n${ticks}`;
};

/**
 * A native call as the fenced block it carries. An edit block's markers are put on here, so a
 * call cannot leave them off. Any other call is shown as it was made, which follows no reply
 * form, so the model is told the forms and sees what it sent.
 */
export function callText(call: NativeCall): string {
  const { name, arguments: given } = call.function;
  const { path, search, replace, content, command = given.cmd } = given;
  if (typeof command === "string" && Object.keys(given).length === 1) return fence("bash", command);
  const edit = name === "edit" && typeof search === "string" && typeof replace === "string";
  const body =
    name === "write"
      ? content
      : edit && `<<<<<<< SEARCH\n${search}\n=======\n${replace}\n>>>>>>> REPLACE`;
  if (typeof path === "string" && typeof body === "string") return fence(`${name} ${path}`, body);
  return `${name} ${JSON.stringify(given)}`;
}
