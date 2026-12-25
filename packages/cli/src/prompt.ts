/**
 * Reading a secret from the terminal without echoing it.
 *
 * In terminal mode readline reads the keys itself (the terminal's own echo is
 * off) and writes what it wants shown to its `output`. So readline gets an
 * output of our own that passes text on to the real one until the prompt is
 * on screen and drops everything after that. Only the documented `output`
 * option is involved, never a Node internal.
 */

import { createInterface } from "node:readline/promises";
import { Writable, type Readable } from "node:stream";

export interface PromptStreams {
  input: Readable;
  output: Writable;
}

export async function promptSecret(
  prompt: string,
  { input, output }: PromptStreams = { input: process.stdin, output: process.stderr },
): Promise<string> {
  let muted = false;
  const screen = new Writable({
    write(chunk: Buffer, _encoding, done) {
      if (!muted) output.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input, output: screen, terminal: true, historySize: 0 });
  // Ctrl-C, Ctrl-D and the end of the input close the interface, and Node
  // leaves the question pending when that happens.
  const closed = new Promise<never>((_resolve, reject) => {
    rl.once("close", () => reject(new Error("no API key was entered")));
  });
  try {
    // The prompt is written inside this call, before any key is read.
    const answer = rl.question(prompt);
    muted = true;
    return await Promise.race([answer, closed]);
  } finally {
    rl.close();
    output.write("\n");
  }
}
