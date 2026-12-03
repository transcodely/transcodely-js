/**
 * A presigned storage URL is a bearer credential: its query string carries the
 * signature. Whatever goes wrong with a storage PUT — a network failure, a
 * refusal with an XML body, a redirect, a URL that does not parse — the error
 * the caller gets must not contain it, however that error is printed or
 * serialised.
 */

import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import { UploadError } from "../../src/errors.js";
import { MIN_PART_SIZE, UploadEngine, type UploadRpcClient } from "../../src/upload.js";

const SECRET = "c2VjcmV0LXNpZ25hdHVyZS1kby1ub3QtbGVhaw";
const SIGNED = `https://bucket.storage.example/videos/vid_1/source.mp4?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAEXAMPLE%2F20261204&X-Amz-Signature=${SECRET}`;

function rpc(uploadUrl: string, partUrl = uploadUrl): UploadRpcClient {
  const video = { id: "vid_1" } as never;
  return {
    createUpload: () => Promise.resolve({ video, uploadUrl }),
    completeUpload: () => Promise.resolve({ video }),
    createMultipartUpload: () =>
      Promise.resolve({
        video,
        uploadId: "up_1",
        parts: [1, 2].map((partNumber) => ({ partNumber, uploadUrl: `${partUrl}&partNumber=${String(partNumber)}` })) as never,
      }),
    getUploadPartUrls: () => Promise.resolve({ parts: [] }),
    completeMultipartUpload: () => Promise.resolve({ video }),
    abortMultipartUpload: () => Promise.resolve({}),
  };
}

/** Every way an error commonly ends up in a log line or a JSON payload. */
function renderings(err: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  let cur: unknown = err;
  while (cur !== undefined && cur !== null && !seen.has(cur)) {
    seen.add(cur);
    out.push(String(cur));
    out.push(JSON.stringify(cur) ?? "");
    out.push(JSON.stringify(cur, Object.getOwnPropertyNames(cur as object)) ?? "");
    if (cur instanceof Error) {
      out.push(cur.message, cur.stack ?? "");
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  out.push(inspect(err, { depth: 20, showHidden: true }));
  return out;
}

function expectNoSignature(err: unknown): void {
  for (const text of renderings(err)) {
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("X-Amz-Signature");
    expect(text).not.toContain("X-Amz-Credential");
  }
}

async function failure(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (err) {
    return err;
  }
  throw new Error("expected the upload to fail");
}

const blob = (size: number) => new Blob([new Uint8Array(size)]);
const fast = { filename: "a.mp4", maxRetries: 1, retryBaseDelayMs: 1 };

describe("storage PUT errors never carry the presigned URL", () => {
  it("a network failure whose message and cause name the URL (single PUT)", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      // Deno/undici-style: the URL in the message, and again in a nested cause.
      const cause = Object.assign(new Error(`connect ECONNRESET for ${String(input)}`), { code: "ECONNRESET", url: String(input) });
      throw new TypeError(`error sending request for url (${String(input)})`, { cause });
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED), fetchImpl);
    const err = await failure(engine.putFile(blob(10), fast));
    expect(err).toBeInstanceOf(UploadError);
    // Still says what went wrong, and where.
    expect((err as Error).message).toContain("ECONNRESET");
    expect((err as Error).message).toContain("bucket.storage.example");
    expectNoSignature(err);
  });

  it("a network failure on a multipart part", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      throw new TypeError("fetch failed", { cause: new Error(`getaddrinfo ENOTFOUND ${String(input)}`) });
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED, SIGNED), fetchImpl);
    const err = await failure(engine.putFile(blob(MIN_PART_SIZE + 1), { ...fast, partSize: MIN_PART_SIZE }));
    expect(err).toBeInstanceOf(UploadError);
    expect((err as Error).message).toContain("ENOTFOUND");
    expectNoSignature(err);
  });

  it("a network failure is still retried", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      if (calls === 1) throw new TypeError("fetch failed");
      return new Response(null, { status: 200, headers: { etag: '"abc"' } });
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED), fetchImpl);
    await engine.putFile(blob(10), fast);
    expect(calls).toBe(2);
  });

  it("a non-2xx answer with an S3 XML error body that echoes the signature", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><Error><Code>SignatureDoesNotMatch</Code><SignatureProvided>${SECRET}</SignatureProvided><CanonicalRequest>PUT /videos/vid_1/source.mp4 X-Amz-Signature=${SECRET}</CanonicalRequest></Error>`;
    const fetchImpl = (async () =>
      new Response(xml, { status: 403, headers: { "content-type": "application/xml" } })) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED), fetchImpl);
    const err = await failure(engine.putFile(blob(10), fast));
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadError).httpStatus).toBe(403);
    expectNoSignature(err);
  });

  it("a URL that does not parse is refused without echoing it, and not retried", async () => {
    let calls = 0;
    const bad = `https://bucket storage example/x?X-Amz-Signature=${SECRET}`;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      return fetch(input, init);
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(bad), fetchImpl);
    const err = await failure(engine.putFile(blob(10), { ...fast, maxRetries: 3 }));
    expect(err).toBeInstanceOf(UploadError);
    expect(calls).toBe(0);
    expectNoSignature(err);
  });

  it("the runtime's own URL-parse error (Node's fetch puts the URL in the message) is not passed through", async () => {
    // A URL that `new URL` accepts but this fetch refuses, the way Node's
    // fetch refuses a URL carrying credentials: "Request cannot be constructed
    // from a URL that includes credentials: <url>".
    const fetchImpl = (async (input: RequestInfo | URL) => {
      throw Object.assign(new TypeError(`Failed to parse URL from ${String(input)}`), { input: String(input), code: "ERR_INVALID_URL" });
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED), fetchImpl);
    const err = await failure(engine.putFile(blob(10), fast));
    expect(err).toBeInstanceOf(UploadError);
    expectNoSignature(err);
  });
});

describe("storage PUTs do not follow redirects", () => {
  it("asks fetch not to follow a redirect", async () => {
    const modes: (RequestRedirect | undefined)[] = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      modes.push(init?.redirect);
      return new Response(null, { status: 200, headers: { etag: '"abc"' } });
    }) as typeof fetch;
    await new UploadEngine(rpc(SIGNED), fetchImpl).putFile(blob(10), fast);
    await new UploadEngine(rpc(SIGNED, SIGNED), fetchImpl).putFile(blob(MIN_PART_SIZE + 1), { ...fast, partSize: MIN_PART_SIZE });
    expect(modes.length).toBe(3);
    for (const m of modes) expect(m).toBe("manual");
  });

  it("a 307 from storage fails the upload without retrying or naming either URL", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return new Response(null, {
        status: 307,
        headers: { location: `https://elsewhere.example/upload?X-Amz-Signature=${SECRET}` },
      });
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED), fetchImpl);
    const err = await failure(engine.putFile(blob(10), { ...fast, maxRetries: 3 }));
    expect(err).toBeInstanceOf(UploadError);
    expect((err as Error).message).toMatch(/redirect/i);
    expect((err as UploadError).httpStatus).toBe(307);
    expect(calls).toBe(1);
    expectNoSignature(err);
    expect(renderings(err).join("\n")).not.toContain("elsewhere.example");
  });

  it("an opaque redirect (what a browser's fetch returns for redirect: manual) fails too", async () => {
    const fetchImpl = (async () => {
      const res = new Response(null, { status: 200 });
      Object.defineProperty(res, "type", { value: "opaqueredirect" });
      Object.defineProperty(res, "status", { value: 0 });
      Object.defineProperty(res, "ok", { value: false });
      return res;
    }) as typeof fetch;
    const engine = new UploadEngine(rpc(SIGNED), fetchImpl);
    const err = await failure(engine.putFile(blob(10), fast));
    expect(err).toBeInstanceOf(UploadError);
    expect((err as Error).message).toMatch(/redirect/i);
    expectNoSignature(err);
  });
});

describe("storage error redaction edge cases", () => {
  it("a raw space inside the signed query does not let the rest of it through", async () => {
    const tail = "TAILSECRET";
    const spaced = `https://bucket.storage.example/x?X-Amz-Signature=${SECRET} ${tail}`;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      throw new TypeError(`error sending request for url (${String(input)})`);
    }) as typeof fetch;
    const err = await failure(new UploadEngine(rpc(spaced), fetchImpl).putFile(blob(10), fast));
    expectNoSignature(err);
    for (const text of renderings(err)) expect(text).not.toContain(tail);
  });
});
