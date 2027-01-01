import { describe, expect, it, vi } from "vitest";

import { NotFoundError, Transcodely, type UploadedPart } from "../../src/index.js";

function clientWith(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetchMock = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", ...headers },
      }),
  );
  const client = new Transcodely({
    apiKey: "ak_test",
    baseUrl: "https://example.invalid",
    maxRetries: 0,
    fetchImpl: fetchMock as unknown as typeof fetch,
  });
  return { client, fetchMock };
}

function bodyOf(init?: RequestInit): unknown {
  return JSON.parse(new TextDecoder().decode(init!.body as Uint8Array));
}

describe("videos.getMultipartUpload", () => {
  it("returns the parts the bucket holds and sends only the id", async () => {
    const { client, fetchMock } = clientWith(200, {
      upload_id: "mpu_1",
      total_parts: 3,
      size_bytes: "20971520",
      uploaded_parts: [{ part_number: 1, etag: '"abc"', size_bytes: "8388608" }],
    });
    const res = await client.videos.getMultipartUpload({ id: "vid_a1b2c3d4e5f6g7" });
    expect(res.uploadId).toBe("mpu_1");
    expect(res.totalParts).toBe(3);
    expect(res.sizeBytes).toBe(20971520n);
    expect(res.uploadedParts).toHaveLength(1);
    const part: UploadedPart = res.uploadedParts[0]!;
    // The quotes belong to the ETag: completion needs it unchanged.
    expect(part.etag).toBe('"abc"');
    expect(part.partNumber).toBe(1);
    expect(part.sizeBytes).toBe(8388608n);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://example.invalid/transcodely.v1.VideoService/GetMultipartUpload");
    // An unset upload_id is left out: the API refuses an empty one.
    expect(bodyOf(init)).toEqual({ id: "vid_a1b2c3d4e5f6g7" });
    expect(new Headers(init!.headers).has("idempotency-key")).toBe(false);
  });

  it("throws NotFoundError for an upload that is not open", async () => {
    const { client, fetchMock } = clientWith(
      404,
      { code: "not_found", message: "no open upload" },
      { "error-code": "multipart_upload_not_found" },
    );
    await expect(
      client.videos.getMultipartUpload({ id: "vid_a1b2c3d4e5f6g7", uploadId: "mpu_1" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(bodyOf(fetchMock.mock.calls[0]![1])).toMatchObject({ upload_id: "mpu_1" });
  });
});
