import { describe, expect, it, vi } from "vitest";

import { JobService } from "../../src/gen/transcodely/v1/job_connect.js";
import { ListJobsRequest, ListJobsResponse } from "../../src/gen/transcodely/v1/job_pb.js";
import { VideoService } from "../../src/gen/transcodely/v1/video_connect.js";
import {
  GetPlaybackSeriesRequest,
  GetPlaybackSeriesResponse,
  GetSourceDownloadUrlRequest,
  GetSourceDownloadUrlResponse,
  ListVideosRequest,
  ListVideosResponse,
  VideoListOrder as GenVideoListOrder,
  VideoRendition,
  VideoStatsDay,
  VideoStatsTotals,
} from "../../src/gen/transcodely/v1/video_pb.js";
import { AppService } from "../../src/gen/transcodely/v1/app_connect.js";
import {
  UpdateHostingConfigRequest,
  UpdateHostingConfigResponse,
} from "../../src/gen/transcodely/v1/app_pb.js";
import { BillingProfile } from "../../src/gen/transcodely/v1/billing_pb.js";
import { fromJson, toWireJson } from "../../src/codec/json.js";
import { Transcodely } from "../../src/client.js";
import { PreconditionError } from "../../src/errors.js";
import { Apps } from "../../src/resources/apps.js";
import { Jobs } from "../../src/resources/jobs.js";
import { Videos } from "../../src/resources/videos.js";
import { Transport } from "../../src/transport/transport.js";
import { VideoListOrder } from "../../src/index.js";

function makeTransport(): Transport {
  return new Transport({ apiKey: "tk_test", baseUrl: "https://example.invalid" });
}

describe("videos.getSourceDownloadUrl", () => {
  it("dispatches GetSourceDownloadUrl for the video and returns the full response", async () => {
    const transport = makeTransport();
    const res = fromJson(
      {
        download_url: "https://storage.example/source.mp4?sig=abc",
        expires_at: "2026-12-04T12:00:00Z",
        size_bytes: "1048576",
        content_type: "video/mp4",
      },
      GetSourceDownloadUrlResponse,
    );
    const spy = vi.spyOn(transport, "unary").mockResolvedValue(res);

    const out = await new Videos(transport).getSourceDownloadUrl("vid_a1b2c3d4e5f6g7");

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toBe(VideoService.methods.getSourceDownloadUrl);
    const req = spy.mock.calls[0][2] as GetSourceDownloadUrlRequest;
    expect(req).toBeInstanceOf(GetSourceDownloadUrlRequest);
    expect(toWireJson(req)).toEqual({ video_id: "vid_a1b2c3d4e5f6g7" });

    expect(out).toBeInstanceOf(GetSourceDownloadUrlResponse);
    expect(out.downloadUrl).toBe("https://storage.example/source.mp4?sig=abc");
    expect(out.expiresAt?.toDate().toISOString()).toBe("2026-12-04T12:00:00.000Z");
    expect(out.sizeBytes).toBe(1048576n);
    expect(out.contentType).toBe("video/mp4");
  });
});

describe("videos.getSourceDownloadUrl without a stored source", () => {
  it("rejects with PreconditionError on failed_precondition, with no URL in the message", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      seen.push(String(input));
      return new Response(
        JSON.stringify({
          code: "failed_precondition",
          message: "the source of this video was deleted by retention",
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const c = new Transcodely({
      apiKey: "ak_test",
      baseUrl: "https://api.example",
      fetchImpl,
      maxRetries: 0,
    });

    const err = (await c.videos
      .getSourceDownloadUrl("vid_a1b2c3d4e5f6g7")
      .catch((e: unknown) => e)) as PreconditionError;

    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("GetSourceDownloadUrl");
    expect(err).toBeInstanceOf(PreconditionError);
    expect(err.message).toContain("deleted by retention");
    expect(err.message).not.toMatch(/https?:\/\//);
    expect(String(err)).not.toMatch(/https?:\/\//);
  });
});

describe("videos.getPlaybackSeries", () => {
  it("dispatches GetPlaybackSeries with the window and returns the full response", async () => {
    const transport = makeTransport();
    const res = new GetPlaybackSeriesResponse({
      daily: [
        new VideoStatsDay({ date: "2026-12-01", plays: 4, watchSeconds: 300n, uniqueViewers: 3 }),
        new VideoStatsDay({ date: "2026-12-02", plays: 0, watchSeconds: 0n, uniqueViewers: 0 }),
      ],
      totals: new VideoStatsTotals({ plays: 4, watchSeconds: 300n, uniqueViewers: 3 }),
      startDate: "2026-12-01",
      endDate: "2026-12-02",
    });
    const spy = vi.spyOn(transport, "unary").mockResolvedValue(res);

    const out = await new Videos(transport).getPlaybackSeries({
      appId: "app_xyz",
      startDate: "2026-12-01",
      endDate: "2026-12-02",
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toBe(VideoService.methods.getPlaybackSeries);
    expect(toWireJson(spy.mock.calls[0][2] as GetPlaybackSeriesRequest)).toEqual({
      app_id: "app_xyz",
      start_date: "2026-12-01",
      end_date: "2026-12-02",
    });
    expect(out).toBeInstanceOf(GetPlaybackSeriesResponse);
    expect(out.daily.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(out.totals?.plays).toBe(4);
    expect(out.startDate).toBe("2026-12-01");
    expect(out.endDate).toBe("2026-12-02");
  });

  it("can be called with no arguments (the server fills the window)", async () => {
    const transport = makeTransport();
    const spy = vi
      .spyOn(transport, "unary")
      .mockResolvedValue(new GetPlaybackSeriesResponse({}));
    await new Videos(transport).getPlaybackSeries();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(toWireJson(spy.mock.calls[0][2] as GetPlaybackSeriesRequest)).toEqual({});
  });
});

describe("videos.list filters and order", () => {
  it("sends query, tags, visibility and a lowercase order_by on the wire", async () => {
    const transport = makeTransport();
    const spy = vi
      .spyOn(transport, "unary")
      .mockResolvedValue(new ListVideosResponse({ videos: [] }));

    await new Videos(transport).list({
      query: "intro",
      tags: ["course-1", "week-2"],
      visibility: "public",
      orderBy: VideoListOrder.TITLE_ASC,
    });

    expect(spy.mock.calls[0][1]).toBe(VideoService.methods.list);
    expect(toWireJson(spy.mock.calls[0][2] as ListVideosRequest)).toEqual({
      page_size: 20,
      query: "intro",
      tags: ["course-1", "week-2"],
      visibility: "public",
      order_by: "title_asc",
    });
  });

  it("keeps the filters and order on every page of an auto-page walk", async () => {
    const transport = makeTransport();
    const spy = vi
      .spyOn(transport, "unary")
      .mockResolvedValueOnce(new ListVideosResponse({ videos: [], nextPageToken: "tok1" }))
      .mockResolvedValueOnce(new ListVideosResponse({ videos: [], nextPageToken: "" }));

    for await (const _ of new Videos(transport)
      .list({ tags: ["course-1"], orderBy: VideoListOrder.DURATION_DESC })
      .autoPage()) {
      // no items
    }

    expect(spy).toHaveBeenCalledTimes(2);
    const second = toWireJson(spy.mock.calls[1][2] as ListVideosRequest) as Record<string, unknown>;
    expect(second.page_token).toBe("tok1");
    expect(second.tags).toEqual(["course-1"]);
    expect(second.order_by).toBe("duration_desc");
  });

  it("re-exports VideoListOrder from the package root", () => {
    expect(VideoListOrder).toBe(GenVideoListOrder);
    expect(VideoListOrder.SIZE_DESC).toBe(4);
  });
});

describe("jobs.list inputVideoId", () => {
  it("sends input_video_id on the wire", async () => {
    const transport = makeTransport();
    const spy = vi
      .spyOn(transport, "unary")
      .mockResolvedValue(new ListJobsResponse({ jobs: [] }));

    await new Jobs(transport).list({ inputVideoId: "vid_a1b2c3d4e5f6g7" });

    expect(spy.mock.calls[0][1]).toBe(JobService.methods.list);
    const wire = toWireJson(spy.mock.calls[0][2] as ListJobsRequest) as Record<string, unknown>;
    expect(wire.input_video_id).toBe("vid_a1b2c3d4e5f6g7");
  });
});

describe("apps.updateHostingConfig clearCorsAllowedOrigins", () => {
  it("sends clear_cors_allowed_origins on the wire", async () => {
    const transport = makeTransport();
    const spy = vi
      .spyOn(transport, "unary")
      .mockResolvedValue(new UpdateHostingConfigResponse({}));

    await new Apps(transport).updateHostingConfig({
      id: "app_k1l2m3n4o5",
      clearCorsAllowedOrigins: true,
    });

    expect(spy.mock.calls[0][1]).toBe(AppService.methods.updateHostingConfig);
    const wire = toWireJson(spy.mock.calls[0][2] as UpdateHostingConfigRequest) as Record<
      string,
      unknown
    >;
    expect(wire.clear_cors_allowed_origins).toBe(true);
  });
});

describe("new response fields decode", () => {
  it("VideoRendition.quality_tier and BillingProfile.checkout_available", () => {
    const rendition = fromJson(
      { resolution: "1080p", quality_tier: "premium" },
      VideoRendition,
    );
    expect(rendition.qualityTier).toBe("premium");

    const profile = fromJson({ checkout_available: true }, BillingProfile);
    expect(profile.checkoutAvailable).toBe(true);
  });
});
