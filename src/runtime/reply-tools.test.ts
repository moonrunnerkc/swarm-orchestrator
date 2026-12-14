import { describe, expect, it } from "vitest";
import { callText, replyTools } from "./reply-tools.ts";

const call = (name: string, given: Record<string, unknown>) => ({
  function: { name, arguments: given },
});
const block = "<<<<<<< SEARCH\nx = 1\n=======\nx = 2\n>>>>>>> REPLACE";

describe("a native call read as the reply form it carries", () => {
  it("declares the three forms that act on the tree", () => {
    expect(replyTools.map((one) => one.function.name)).toEqual(["bash", "edit", "write"]);
  });

  it("reads a shell command as its bash block", () => {
    expect(callText(call("bash", { command: "ls -a" }))).toBe("```bash\nls -a\n```");
    expect(callText(call("run", { cmd: "pwd" }))).toBe("```bash\npwd\n```");
  });

  it("reads an edit and a write with the file given apart", () => {
    expect(callText(call("edit", { path: "src/a.py", search: "x = 1", replace: "x = 2" }))).toBe(
      `\`\`\`edit src/a.py\n${block}\n\`\`\``,
    );
    // A file whose text holds a fence of three is fenced with four.
    expect(callText(call("write", { path: "a.md", content: "```\nx\n```" }))).toBe(
      "````write a.md\n```\nx\n```\n````",
    );
  });

  it("shows any other call as it was made, which follows no form", () => {
    // No file named: there is no block to make, and the model sees what it sent.
    expect(callText(call("edit", { edit: block }))).toMatch(/^edit \{"edit":/);
    // A passage with no replacement is no edit.
    expect(callText(call("edit", { path: "a.py", search: "x" }))).toMatch(/^edit \{"path":/);
    expect(callText(call("search", { query: "x", top: 3 }))).toBe('search {"query":"x","top":3}');
  });
});
