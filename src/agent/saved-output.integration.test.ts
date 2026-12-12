import { describe, expect, it } from "vitest";
import { bash, fixture, scripted } from "./test-doubles.ts";

describe("a long output saved for the model to read again", () => {
  // Printed whole, the saved file was cut in the middle as the first output was and saved under
  // a new name, which the model printed whole again: a run could spend every turn on it.
  it("is not saved again when a command prints it whole, and the model is told how to read a part", async () => {
    const model = scripted([bash("seq 1 5000"), bash("cat .swarm/outputs/*.txt"), bash("true")]);
    await (await fixture({ "a.mjs": "export const a = 1;\n" })).run(model, { maxSteps: 3 });
    const told = (turn: number) => model.seen[turn]?.at(-1)?.content ?? "";
    const first = /\[full output: (\S+\.txt), 5001 lines\./.exec(told(1))?.[1];
    expect(first).toMatch(/^\.swarm\/outputs\/[0-9a-f]{16}\.txt$/);
    expect(told(1)).toContain(`read the part you need with \`sed -n '<first>,<last>p' ${first}\``);
    expect(told(2)).toContain(`[full output: ${first}, 5001 lines.`);
  });
});
