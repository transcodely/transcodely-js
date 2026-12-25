import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import { promptSecret } from "../src/prompt.js";

/**
 * These run Node's real `readline/promises` over in-memory streams, in
 * terminal mode, so what reaches `output` is what a terminal would be sent.
 * A stand-in for readline cannot test this: it proves only that the prompt
 * agrees with the stand-in.
 */
function terminal(): { input: PassThrough; output: PassThrough; shown: () => string } {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = "";
  output.setEncoding("utf8");
  output.on("data", (text: string) => (shown += text));
  return { input, output, shown: () => shown };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("promptSecret", () => {
  it("shows the prompt, returns the answer and never echoes the typed characters", async () => {
    const { input, output, shown } = terminal();
    const answer = promptSecret("API key: ", { input, output });
    await settle();
    const prompted = shown();
    expect(prompted).toContain("API key: ");
    for (const char of "ak_secret_key") {
      input.write(char);
      await settle();
    }
    input.write("\r");
    expect(await answer).toBe("ak_secret_key");
    await settle();
    // After the prompt, nothing but the line break that ends it: not a
    // character of the key, and no cursor movement that gives its length away.
    expect(shown()).toBe(`${prompted}\n`);
  });

  it("honours backspace and a pasted key without echoing either", async () => {
    const { input, output, shown } = terminal();
    const answer = promptSecret("API key: ", { input, output });
    input.write("ak_pastedX");
    input.write("\x7f");
    input.write("\r");
    expect(await answer).toBe("ak_pasted");
    await settle();
    expect(shown()).not.toContain("pasted");
  });

  it.each([
    ["Ctrl-C", "\x03"],
    ["Ctrl-D", "\x04"],
  ])("rejects on %s instead of waiting forever", async (_name, key) => {
    const { input, output } = terminal();
    const answer = promptSecret("API key: ", { input, output });
    input.write(key);
    await expect(answer).rejects.toThrow("no API key was entered");
  });

  it("rejects when the input ends before an answer", async () => {
    const { input, output } = terminal();
    const answer = promptSecret("API key: ", { input, output });
    input.end();
    await expect(answer).rejects.toThrow("no API key was entered");
  });
});
