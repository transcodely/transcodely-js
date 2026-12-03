/**
 * The README's player and wait snippets type-check against the SDK source.
 * Every ```ts / ```tsx fence under "## Play a video" and "## Wait for a job or
 * a video" is written to its own module and checked with tsc in one project,
 * with a few globals the snippets leave to the reader (your auth, your ids).
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

import { ROOT } from "../package/build.js";

const exec = promisify(execFile);

const SECTIONS = ["## Play a video", "## Wait for a job or a video"];

const GLOBALS = `
declare const client: import("@transcodely/sdk").Transcodely;
declare const token: string;
declare const jobId: string;
declare const videoId: string;
declare function currentUser(request: Request): Promise<{ id: string }>;
declare function markLessonDone(videoId: string): void;
`;

export function snippets(readme: string, heading: string): { lang: string; code: string }[] {
  const start = readme.indexOf(`\n${heading}\n`);
  if (start < 0) throw new Error(`README has no "${heading}"`);
  const end = readme.indexOf("\n## ", start + heading.length + 2);
  const section = readme.slice(start, end < 0 ? undefined : end);
  return [...section.matchAll(/```(tsx?)\n([\s\S]*?)```/g)].map((m) => ({ lang: m[1]!, code: m[2]! }));
}

describe("README snippets", () => {
  it("type-check", async () => {
    const readme = await readFile(join(ROOT, "README.md"), "utf8");
    const blocks = SECTIONS.flatMap((h) => snippets(readme, h));
    expect(blocks.length).toBeGreaterThanOrEqual(4);
    const dir = await mkdtemp(join(tmpdir(), "transcodely-readme-"));
    try {
      const files = ["globals.d.ts"];
      await writeFile(join(dir, "globals.d.ts"), GLOBALS);
      for (const [i, b] of blocks.entries()) {
        const name = `snippet${i}.${b.lang}`;
        // `export {}` makes each snippet a module, as it would be in an app.
        await writeFile(join(dir, name), `${b.code}\nexport {};\n`);
        files.push(name);
      }
      const at = (p: string) => [join(ROOT, p)];
      await writeFile(
        join(dir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            lib: ["ES2022", "DOM", "DOM.Iterable"],
            jsx: "react-jsx",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            types: ["node"],
            typeRoots: [join(ROOT, "node_modules", "@types")],
            baseUrl: ROOT,
            paths: {
              "@transcodely/sdk": at("src/index.ts"),
              "@transcodely/sdk/upload": at("src/browser-upload/index.ts"),
              "@transcodely/sdk/player": at("src/player/index.ts"),
              "@transcodely/sdk/player/element": at("src/player/define.ts"),
              "@transcodely/sdk/react": at("src/react/index.ts"),
              react: at("node_modules/@types/react"),
              "react/jsx-runtime": at("node_modules/@types/react/jsx-runtime"),
            },
          },
          files,
        }),
      );
      const tsc = join(ROOT, "node_modules", "typescript", "bin", "tsc");
      const out = await exec(process.execPath, [tsc, "-p", dir]).then(
        (r) => r.stdout,
        (e: { stdout?: string }) => e.stdout ?? String(e),
      );
      expect(out).toBe("");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
