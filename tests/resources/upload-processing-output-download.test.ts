import { describe, expect, it, vi } from "vitest";

import { JobService } from "../../src/gen/transcodely/v1/job_connect.js";
import {
  GetOutputDownloadUrlRequest,
  GetOutputDownloadUrlResponse,
} from "../../src/gen/transcodely/v1/job_pb.js";
import {
  CreateFromUrlRequest,
  CreateMultipartUploadRequest,
  CreateUploadRequest,
  UpdateVideoRequest,
  Video,
} from "../../src/gen/transcodely/v1/video_pb.js";
import { Timestamp } from "@bufbuild/protobuf";
import { fromJson, toWireJson } from "../../src/codec/json.js";
import { Transcodely } from "../../src/client.js";
import { PreconditionError } from "../../src/errors.js";
import { Jobs } from "../../src/resources/jobs.js";
import { Transport } from "../../src/transport/transport.js";
import { UploadProcessing, VideoStatus } from "../../src/index.js";

function makeTransport(): Transport {
  return new Transport({ apiKey: "tk_test", baseUrl: "https://example.invalid" });
}

const EXPIRES = Timestamp.fromDate(new Date("2027-01-01T00:00:00Z"));

describe("upload processing", () => {
  it("is exported with lowercase wire values", () => {
    expect(UploadProcessing.AUTO).toBe(1);
    expect(UploadProcessing.NONE).toBe(2);
    expect(VideoStatus.UPLOADED).toBe(7);
  });

  it("serializes processing as a lowercase enum and expires_at as snake_case on both upload creates", () => {
    const single = toWireJson(
      new CreateUploadRequest({ filename: "a.mp4", processing: UploadProcessing.NONE, expiresAt: EXPIRES }),
    );
    expect(single).toMatchObject({ filename: "a.mp4", processing: "none", expires_at: "2027-01-01T00:00:00Z" });

    const multi = toWireJson(
      new CreateMultipartUploadRequest({ filename: "a.mp4", processing: UploadProcessing.AUTO, expiresAt: EXPIRES }),
    );
    expect(multi).toMatchObject({ processing: "auto", expires_at: "2027-01-01T00:00:00Z" });
  });

  it("decodes a video in status uploaded with its expiry", () => {
    const v = fromJson({ id: "vid_a1b2c3d4e5f6g7", status: "uploaded", expires_at: "2027-01-01T00:00:00Z" }, Video);
    expect(v.status).toBe("uploaded");
    expect(v.expiresAt?.toDate().toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("video expiry", () => {
  it("serializes expires_at on create-from-url and clear_expires_at on update", () => {
    expect(toWireJson(new CreateFromUrlRequest({ url: "https://example.com/a.mp4", expiresAt: EXPIRES }))).toMatchObject({
      expires_at: "2027-01-01T00:00:00Z",
    });
    const update = toWireJson(new UpdateVideoRequest({ id: "vid_a1b2c3d4e5f6g7", clearExpiresAt: true }));
    expect(update).toMatchObject({ id: "vid_a1b2c3d4e5f6g7", clear_expires_at: true });
    expect(update).not.toHaveProperty("expires_at");
  });
});

describe("jobs.getOutputDownloadUrl", () => {
  it("dispatches GetOutputDownloadUrl for the job and output and returns the full response", async () => {
    const transport = makeTransport();
    const res = fromJson(
      {
        download_url: "https://storage.example/out.mp4?sig=abc",
        expires_at: "2026-12-10T13:00:00Z",
        size_bytes: "2048",
        content_type: "video/mp4",
        filename: "out.mp4",
      },
      GetOutputDownloadUrlResponse,
    );
    const spy = vi.spyOn(transport, "unary").mockResolvedValue(res);

    const out = await new Jobs(transport).getOutputDownloadUrl("job_a1b2c3d4e5f6", "out_a1b2c3d4e5f6g7");

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toBe(JobService.methods.getOutputDownloadUrl);
    const req = spy.mock.calls[0][2] as GetOutputDownloadUrlRequest;
    expect(req).toBeInstanceOf(GetOutputDownloadUrlRequest);
    expect(toWireJson(req)).toEqual({ job_id: "job_a1b2c3d4e5f6", output_id: "out_a1b2c3d4e5f6g7" });

    expect(out.downloadUrl).toBe("https://storage.example/out.mp4?sig=abc");
    expect(out.expiresAt?.toDate().toISOString()).toBe("2026-12-10T13:00:00.000Z");
    expect(out.sizeBytes).toBe(2048n);
    expect(out.contentType).toBe("video/mp4");
    expect(out.filename).toBe("out.mp4");
  });

  it.each(["output_not_completed", "output_not_single_file", "output_not_managed", "output_deleted"])(
    "rejects with PreconditionError carrying code %s",
    async (code) => {
      const seen: string[] = [];
      const fetchImpl = (async (input: RequestInfo | URL) => {
        seen.push(String(input));
        return new Response(
          JSON.stringify({
            code: "failed_precondition",
            message: "this output cannot be downloaded",
            details: [{ type: "transcodely.v1.ErrorDetails", value: "", debug: { code, message: "refused" } }],
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch;
      const c = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });

      const err = (await c.jobs
        .getOutputDownloadUrl("job_a1b2c3d4e5f6", "out_a1b2c3d4e5f6g7")
        .catch((e: unknown) => e)) as PreconditionError;

      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("transcodely.v1.JobService/GetOutputDownloadUrl");
      expect(err).toBeInstanceOf(PreconditionError);
      expect(err.code).toBe(code);
    },
  );
});
