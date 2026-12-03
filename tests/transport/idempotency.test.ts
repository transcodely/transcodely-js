/**
 * Idempotent replay and request ids, against the API's behaviour from 5.53.1:
 *
 * - a retry with the same Idempotency-Key, body and API key gets the first
 *   response back, marked `Idempotent-Replayed: true`;
 * - a retry whose first response was not stored (it held a secret or a signed
 *   URL) answers `already_exists`, with `idempotent-replay: 1` and the created
 *   resources' ids (`video-id`, `upload-id`) as Connect error metadata, which a
 *   unary call receives as response headers;
 * - every response carries `X-Request-Id: req_…`.
 */

import { describe, expect, it } from "vitest";

import { Transcodely } from "../../src/client.js";
import {
  ConflictError,
  IdempotentReplayError,
  UploadAlreadyCreatedError,
  UploadError,
} from "../../src/errors.js";
import { MIN_PART_SIZE } from "../../src/upload.js";
import { mapHttpError } from "../../src/transport/error-mapping.js";

const UPLOAD_ID = `2~AbC-_dEf.gHi+jK/lMn=${"x".repeat(60)}`;

interface Seen {
  method: string;
  key: string | null;
}

type Answer = (method: string, attempt: number) => Response;

function fakeApi(answer: Answer) {
  const seen: Seen[] = [];
  const attempts = new Map<string, number>();
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://api.example/")) {
      // Storage: accept every PUT.
      return new Response(null, { status: 200, headers: { etag: '"e"' } });
    }
    const method = url.split("/").pop()!;
    const n = (attempts.get(method) ?? 0) + 1;
    attempts.set(method, n);
    seen.push({ method, key: new Headers(init?.headers).get("idempotency-key") });
    return answer(method, n);
  }) as typeof fetch;
  return { seen, fetchImpl };
}

const ok = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });

const connectError = (status: number, code: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ code, message: "x" }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

const client = (fetchImpl: typeof fetch) =>
  new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 2 });

describe("already_exists replay metadata", () => {
  it("maps to IdempotentReplayError, a ConflictError carrying the created resources' ids", () => {
    const err = mapHttpError({
      status: 409,
      body: { code: "already_exists", message: "Idempotency-Key replay: re-fetch the resource" },
      headers: new Headers({
        "idempotent-replay": "1",
        "video-id": "vid_a1b2c3d4e5f6g7",
        // Ceph RGW multipart upload ids carry `~` (and can be long).
        "upload-id": UPLOAD_ID,
        "x-request-id": "req_abc",
        "x-amz-cf-id": "not-a-resource",
        "cf-request-id": "cf1",
        "fly-request-id": "fly1",
        "cf-ray-id": "ray1",
        "edge-request-id": "edge1",
        "upstream-trace-id": "tr1",
        "content-type": "application/json",
      }),
    });
    expect(err).toBeInstanceOf(IdempotentReplayError);
    expect(err).toBeInstanceOf(ConflictError);
    // camelCase like every wire field in this SDK: `video-id` → `videoId`.
    expect((err as IdempotentReplayError).resourceIds).toEqual({
      videoId: "vid_a1b2c3d4e5f6g7",
      uploadId: UPLOAD_ID,
    });
    expect(err.requestId).toBe("req_abc");
  });

  it("ignores id values that are empty, too long or not printable ASCII", () => {
    const err = mapHttpError({
      status: 409,
      body: { code: "already_exists", message: "x" },
      headers: new Headers({ "idempotent-replay": "1", "video-id": "v".repeat(257), "upload-id": "é1" }),
    });
    expect((err as IdempotentReplayError).resourceIds).toEqual({});
  });

  it("an already_exists without the replay marker stays a plain ConflictError (older API, slug taken)", () => {
    const err = mapHttpError({
      status: 409,
      body: { code: "already_exists", message: "slug taken" },
      headers: new Headers({ "video-id": "vid_x" }),
    });
    expect(err).toBeInstanceOf(ConflictError);
    expect(err).not.toBeInstanceOf(IdempotentReplayError);
  });

  it("a key reused for a different body (no replay marker) stays a plain ConflictError", () => {
    const err = mapHttpError({
      status: 409,
      body: { code: "already_exists", message: "Idempotency-Key has been used with a different request body" },
      headers: new Headers(),
    });
    expect(err).not.toBeInstanceOf(IdempotentReplayError);
  });
});

describe("lastResponse", () => {
  it("reports a replayed response, and the next fresh one as not replayed", async () => {
    let n = 0;
    const { fetchImpl } = fakeApi(() =>
      ok({ preset: { id: "pst_1" } }, { "x-request-id": `req_${String(++n)}`, ...(n === 1 ? { "idempotent-replayed": "true" } : {}) }),
    );
    const c = client(fetchImpl);
    expect(c.lastResponse).toBeUndefined();
    await c.presets.create({ name: "a" } as never);
    expect(c.lastResponse).toEqual({ requestId: "req_1", httpStatus: 200, idempotentReplayed: true });
    expect(c.lastRequestId).toBe("req_1");
    await c.presets.create({ name: "a" } as never);
    expect(c.lastResponse).toEqual({ requestId: "req_2", httpStatus: 200, idempotentReplayed: false });
  });

  it("is set by a failed call too, with the error's request id", async () => {
    const { fetchImpl } = fakeApi(() => connectError(404, "not_found", { "x-request-id": "req_nf" }));
    const c = client(fetchImpl);
    const err = await c.presets.get("pst_x").catch((e: unknown) => e);
    expect((err as ConflictError).requestId).toBe("req_nf");
    expect(c.lastRequestId).toBe("req_nf");
    expect(c.lastResponse).toEqual({ requestId: "req_nf", httpStatus: 404, idempotentReplayed: false });
  });
});

describe("putFile when the create call's response was lost", () => {
  it("single PUT: surfaces the video the first attempt created", async () => {
    const { seen, fetchImpl } = fakeApi((method, attempt) => {
      if (method === "CreateUpload" && attempt === 1) return connectError(503, "unavailable");
      if (method === "CreateUpload") {
        return connectError(409, "already_exists", { "idempotent-replay": "1", "video-id": "vid_lost", "x-request-id": "req_2" });
      }
      throw new Error(`unexpected ${method}`);
    });
    const err = await client(fetchImpl)
      .uploads.putFile(new Blob([new Uint8Array(10)]), { filename: "a.mp4" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UploadAlreadyCreatedError);
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadAlreadyCreatedError).videoId).toBe("vid_lost");
    expect((err as UploadAlreadyCreatedError).uploadId).toBeUndefined();
    expect((err as UploadAlreadyCreatedError).requestId).toBe("req_2");
    expect((err as Error).message).toContain("vid_lost");
    expect((err as UploadAlreadyCreatedError).cause).toBeInstanceOf(IdempotentReplayError);
    // Both attempts were the same request: one key, reused on the SDK's retry.
    expect(seen.map((s) => s.method)).toEqual(["CreateUpload", "CreateUpload"]);
    expect(seen[0]!.key).toBeTruthy();
    expect(seen[1]!.key).toBe(seen[0]!.key);
  });

  it("multipart: surfaces the video and the multipart upload id", async () => {
    const { fetchImpl } = fakeApi((method, attempt) => {
      if (method === "CreateMultipartUpload" && attempt === 1) return connectError(503, "unavailable");
      if (method === "CreateMultipartUpload") {
        return connectError(409, "already_exists", {
          "idempotent-replay": "1",
          "video-id": "vid_lost",
          "upload-id": UPLOAD_ID,
        });
      }
      throw new Error(`unexpected ${method}`);
    });
    const err = await client(fetchImpl)
      .uploads.putFile(new Blob([new Uint8Array(MIN_PART_SIZE + 1)]), { filename: "a.mp4", partSize: MIN_PART_SIZE })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UploadAlreadyCreatedError);
    expect((err as UploadAlreadyCreatedError).videoId).toBe("vid_lost");
    expect((err as UploadAlreadyCreatedError).uploadId).toBe(UPLOAD_ID);
  });

  it("an API that does not send the ids leaves the plain ConflictError as it was", async () => {
    const { fetchImpl } = fakeApi((method, attempt) =>
      attempt === 1 ? connectError(503, "unavailable") : connectError(409, "already_exists"),
    );
    const err = await client(fetchImpl)
      .uploads.putFile(new Blob([new Uint8Array(10)]), { filename: "a.mp4" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err).not.toBeInstanceOf(UploadAlreadyCreatedError);
  });
});
