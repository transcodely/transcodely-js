import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  WebhookPayloadError,
  WebhookSignatureError,
  WebhookTimestampError,
} from "../../src/errors.js";
import { App, AppStatus } from "../../src/gen/transcodely/v1/app_pb.js";
import {
  Import,
  ImportPauseReason,
  ImportSourceType,
  ImportStatus,
} from "../../src/gen/transcodely/v1/import_pb.js";
import { Job, JobOutput, JobStatus, OutputStatus } from "../../src/gen/transcodely/v1/job_pb.js";
import {
  InsightsSource,
  InsightsStatus,
  TranscriptInsights,
} from "../../src/gen/transcodely/v1/subtitles_pb.js";
import { Video, VideoHighlightStatus } from "../../src/gen/transcodely/v1/video_pb.js";
import { ViewerProgress } from "../../src/gen/transcodely/v1/viewer_progress_pb.js";
import { constructEvent } from "../../src/webhooks/construct-event.js";

const SECRET = "whsec_test_12345678901234567890abcdef";
const TS = 1_716_480_293;
const NOW = () => TS;

interface EnvelopeInput {
  id?: string;
  object?: string;
  apiVersion?: string;
  created?: string;
  type?: string;
  data?: unknown;
  pendingWebhooks?: number;
  request?: unknown;
}

function envelope(overrides: EnvelopeInput = {}): string {
  const base = {
    id: "evt_abc123",
    object: "event",
    api_version: "2026-05-23",
    created: "2026-05-24T10:55:08Z",
    type: "job.succeeded",
    data: { id: "job_abc", object: "job", status: "completed", input_url: "https://x/in.mp4" },
    pending_webhooks: 0,
    request: { id: "req_xyz", idempotency_key: null as string | null },
  };
  if (overrides.id !== undefined) base.id = overrides.id;
  if (overrides.object !== undefined) base.object = overrides.object;
  if (overrides.apiVersion !== undefined) base.api_version = overrides.apiVersion;
  if (overrides.created !== undefined) base.created = overrides.created;
  if (overrides.type !== undefined) base.type = overrides.type;
  if (overrides.data !== undefined) (base as Record<string, unknown>).data = overrides.data;
  if (overrides.pendingWebhooks !== undefined) base.pending_webhooks = overrides.pendingWebhooks;
  if (overrides.request !== undefined) (base as Record<string, unknown>).request = overrides.request;
  return JSON.stringify(base);
}

function header(body: string, ts = TS, secret = SECRET): string {
  const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  return `t=${ts},v1=${sig}`;
}

describe("constructEvent — happy paths", () => {
  it("decodes video.viewer.completed with ViewerProgress data, not a Video", () => {
    // The player contract §7 payload.
    const body = envelope({
      type: "video.viewer.completed",
      data: {
        id: "vpg_a1b2c3d4e5f6g7",
        object: "viewer_progress",
        app_id: "app_test_demo",
        video_id: "vid_a1b2c3d4e5f6g7",
        viewer_id: "user_8841",
        position_seconds: 598.0,
        played_seconds: 553,
        duration_seconds: 613.0,
        percent_played: 0.902,
        complete_threshold: 0.9,
        completed: true,
        completed_at: "2026-12-01T10:12:44Z",
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:12:44Z",
      },
      request: { id: null, idempotency_key: null },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("video.viewer.completed");
    expect(event.data).toBeInstanceOf(ViewerProgress);
    expect(event.data).not.toBeInstanceOf(Video);
    const p = event.data as ViewerProgress;
    expect(p.viewerId).toBe("user_8841");
    expect(p.videoId).toBe("vid_a1b2c3d4e5f6g7");
    expect(p.playedSeconds).toBe(553);
    expect(p.percentPlayed).toBe(0.902);
    expect(p.completeThreshold).toBe(0.9);
    expect(p.completed).toBe(true);
    expect(p.completedAt?.toDate().toISOString()).toBe("2026-12-01T10:12:44.000Z");
    expect(event.request).toEqual({ id: null, idempotencyKey: null });
  });

  it("decodes a job.succeeded event with Job data", () => {
    const body = envelope({ type: "job.succeeded" });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("job.succeeded");
    expect(event.id).toBe("evt_abc123");
    expect(event.object).toBe("event");
    expect(event.apiVersion).toBe("2026-05-23");
    expect(event.created).toBe("2026-05-24T10:55:08Z");
    expect(event.pendingWebhooks).toBe(0);
    expect(event.request).toEqual({ id: "req_xyz", idempotencyKey: null });
    expect(event.data).toBeInstanceOf(Job);
    expect((event.data as Job).id).toBe("job_abc");
    expect((event.data as Job).inputUrl).toBe("https://x/in.mp4");
    // The server sends simplified lowercase enums ("completed"); the SDK must
    // expand them back to the proto enum before fromJson, or the field is
    // silently zeroed to UNSPECIFIED. This is the C1 regression guard.
    expect((event.data as Job).status).toBe(JobStatus.COMPLETED);
  });

  it("decodes an output.ready event with JobOutput data", () => {
    const body = envelope({
      type: "output.ready",
      data: { id: "jot_abc", status: "completed", output_url: "https://cdn/out.m3u8", progress: 100 },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("output.ready");
    expect(event.data).toBeInstanceOf(JobOutput);
    expect((event.data as JobOutput).id).toBe("jot_abc");
    expect((event.data as JobOutput).outputUrl).toBe("https://cdn/out.m3u8");
    expect((event.data as JobOutput).status).toBe(OutputStatus.COMPLETED);
  });

  it("decodes a video.uploaded event with Video data", () => {
    const body = envelope({
      type: "video.uploaded",
      data: { id: "vid_abc", object: "video", status: "ready" },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("video.uploaded");
    expect(event.data).toBeInstanceOf(Video);
    expect((event.data as Video).id).toBe("vid_abc");
    // Video.status/visibility are plain string fields on the proto (not enums),
    // so they pass through verbatim and are unaffected by enum expansion.
    expect((event.data as Video).status).toBe("ready");
  });

  // The import events carry the Import as ImportService.Get returns it; this
  // payload is the API's own test fixture for import.paused
  // (internal/services/webhooks/test_fixtures.go).
  it.each([
    ["import.paused", "paused", ImportStatus.PAUSED],
    ["import.completed", "completed", ImportStatus.COMPLETED],
  ])("decodes an %s event with Import data", (type, status, expected) => {
    const body = envelope({
      type,
      data: {
        object: "import",
        id: "imp_test_abc123",
        app_id: "app_test_demo",
        status,
        pause_reason: status === "paused" ? "spend_cap_reached" : undefined,
        source: { type: "urls" },
        max_spend_eur: 10.0,
        spent_eur: 6.2,
        reserved_eur: 3.25,
        quote: { item_count: 30, estimated_encode_eur: 19.5, currency: "EUR" },
        counts: { pending: 15, running: 5, succeeded: 10 },
        created_at: "2026-01-01T00:00:00Z",
      },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe(type);
    expect(event.data).toBeInstanceOf(Import);
    const imp = event.data as Import;
    expect(imp.id).toBe("imp_test_abc123");
    expect(imp.status).toBe(expected);
    expect(imp.pauseReason).toBe(status === "paused" ? ImportPauseReason.SPEND_CAP_REACHED : undefined);
    expect(imp.source?.type).toBe(ImportSourceType.URLS);
    expect(imp.maxSpendEur).toBe(10);
    expect(imp.quote?.itemCount).toBe(30);
    expect(imp.counts?.running).toBe(5);
  });

  it("decodes an app.created event with App data", () => {
    const body = envelope({
      type: "app.created",
      data: { id: "app_abc", object: "app", name: "My App", status: "active" },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("app.created");
    expect(event.data).toBeInstanceOf(App);
    expect((event.data as App).id).toBe("app_abc");
    expect((event.data as App).name).toBe("My App");
    expect((event.data as App).status).toBe(AppStatus.ACTIVE);
  });

  it("decodes video.insights.* events as TranscriptInsights (not a mis-decoded Video)", () => {
    const body = envelope({
      type: "video.insights.ready",
      data: {
        id: "ins_abc123",
        source: "video",
        video_id: "vid_abc",
        language: "eng",
        status: "ready",
        summary: "A talk.",
        fee_eur: 0.07,
      },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("video.insights.ready");
    expect(event.data).toBeInstanceOf(TranscriptInsights);
    expect(event.data).not.toBeInstanceOf(Video);
    const ins = event.data as TranscriptInsights;
    expect(ins.id).toBe("ins_abc123");
    expect(ins.source).toBe(InsightsSource.VIDEO);
    expect(ins.videoId).toBe("vid_abc");
    expect(ins.language).toBe("eng");
    expect(ins.status).toBe(InsightsStatus.READY);
    expect(ins.summary).toBe("A talk.");
    expect(ins.feeEur).toBe(0.07);

    const failedBody = envelope({
      type: "video.insights.failed",
      data: { id: "ins_def456", source: "video", video_id: "vid_abc", status: "failed", error_code: "insights_failed" },
    });
    const failed = constructEvent(failedBody, header(failedBody), SECRET, { now: NOW });
    expect(failed.data).toBeInstanceOf(TranscriptInsights);
    expect((failed.data as TranscriptInsights).status).toBe(InsightsStatus.FAILED);
    expect((failed.data as TranscriptInsights).errorCode).toBe("insights_failed");
  });

  it("decodes video.highlights.* events as a Video carrying its highlights", () => {
    const body = envelope({
      type: "video.highlights.ready",
      data: {
        id: "vid_abc",
        highlights: [
          { id: "hl_a1b2c3d4e5f6g7", start_seconds: 18.5, end_seconds: 31.5, status: "ready", playback_url: "https://cdn.example/x.mp4", language: "eng" },
          { id: "hl_b1b2c3d4e5f6g7", status: "failed", error_code: "queue_limit_exceeded", language: "eng" },
        ],
      },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("video.highlights.ready");
    expect(event.data).toBeInstanceOf(Video);
    const hl = (event.data as Video).highlights;
    expect(hl).toHaveLength(2);
    expect(hl[0].status).toBe(VideoHighlightStatus.READY);
    expect(hl[0].startSeconds).toBe(18.5);
    expect(hl[0].playbackUrl).toBe("https://cdn.example/x.mp4");
    expect(hl[1].status).toBe(VideoHighlightStatus.FAILED);
    expect(hl[1].errorCode).toBe("queue_limit_exceeded");
  });

  it("leaves a spend-limit event's data as the raw notification (not a mis-decoded App)", () => {
    const notification = {
      app_id: "app_sl",
      period_start: "2026-05-01",
      period_end: "2026-06-01",
      limit_eur: 100,
      spent_eur: 82.5,
      threshold_pct: 80,
      currency: "EUR",
    };
    const body = envelope({ type: "app.spend_limit_warning", data: notification });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("app.spend_limit_warning");
    // Despite the "app." prefix, these events carry a notification payload, not
    // an App snapshot — data must be the raw parsed object, not an App instance.
    expect(event.data).not.toBeInstanceOf(App);
    expect(event.data).toEqual(notification);
  });

  it("preserves a non-null request.idempotencyKey", () => {
    const body = envelope({ request: { id: "req_xyz", idempotency_key: "user_supplied_key" } });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.request.idempotencyKey).toBe("user_supplied_key");
  });

  it("accepts a null request.id (async-pipeline events have no originating request)", () => {
    // `job.succeeded`/`.failed`/`.progress` are emitted from worker callbacks
    // with no Connect-RPC request scope; the API sends `request.id: null`.
    // Regression guard: the old envelope validator rejected null and made
    // every async job event un-decodable.
    const body = envelope({ request: { id: null, idempotency_key: null } });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("job.succeeded");
    expect(event.request.id).toBeNull();
    expect(event.request.idempotencyKey).toBeNull();
  });

  it("accepts a Buffer body and a Uint8Array body", () => {
    const body = envelope();
    const buf = Buffer.from(body);
    const u8 = new TextEncoder().encode(body);
    expect(() => constructEvent(buf, header(body), SECRET, { now: NOW })).not.toThrow();
    expect(() => constructEvent(u8, header(body), SECRET, { now: NOW })).not.toThrow();
  });

  it("returns an unknown event type with data as a plain object (forward-compat)", () => {
    const body = envelope({
      type: "job.scheduled",
      data: { id: "job_future", object: "job_scheduled" },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("job.scheduled");
    // job.scheduled prefix-matches `job.` so it does decode to Job; pick a
    // type with no prefix match for the genuinely-unknown case
    expect(event.data).toBeInstanceOf(Job);
  });

  it("leaves data as plain object when no prefix matches", () => {
    const body = envelope({
      type: "future.thing",
      data: { id: "ftr_abc", object: "future" },
    });
    const event = constructEvent(body, header(body), SECRET, { now: NOW });
    expect(event.type).toBe("future.thing");
    expect(event.data).toEqual({ id: "ftr_abc", object: "future" });
  });
});

describe("constructEvent — error paths", () => {
  it("WebhookSignatureError when the body is tampered", () => {
    const body = envelope();
    const sig = header(body);
    const tampered = body.replace("evt_abc123", "evt_other000");
    expect(() => constructEvent(tampered, sig, SECRET, { now: NOW })).toThrow(
      WebhookSignatureError,
    );
  });

  it("WebhookSignatureError on wrong secret", () => {
    const body = envelope();
    expect(() => constructEvent(body, header(body), "whsec_other", { now: NOW })).toThrow(
      WebhookSignatureError,
    );
  });

  it("WebhookTimestampError on expired timestamp", () => {
    const body = envelope();
    const expired = TS - 600;
    expect(() => constructEvent(body, header(body, expired), SECRET, { now: NOW })).toThrow(
      WebhookTimestampError,
    );
  });

  it("WebhookPayloadError on malformed JSON", () => {
    const body = "{not valid json";
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });

  it("WebhookPayloadError when object !== 'event'", () => {
    const body = envelope({ object: "something_else" });
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });

  it("WebhookPayloadError when data is a string instead of object", () => {
    const body = JSON.stringify({
      id: "evt_x",
      object: "event",
      api_version: "2026-05-23",
      created: "2026-05-24T10:55:08Z",
      type: "job.succeeded",
      data: "not an object",
      pending_webhooks: 0,
      request: { id: "req_x", idempotency_key: null },
    });
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });

  it("WebhookPayloadError when required envelope field is missing", () => {
    const body = JSON.stringify({
      // missing `id`
      object: "event",
      api_version: "2026-05-23",
      created: "2026-05-24T10:55:08Z",
      type: "job.succeeded",
      data: {},
      pending_webhooks: 0,
      request: { id: "req_x", idempotency_key: null },
    });
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });

  it("WebhookPayloadError when request.idempotency_key is the wrong type", () => {
    const body = envelope({ request: { id: "req_x", idempotency_key: 42 } });
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });

  it("WebhookPayloadError when request.id is the wrong type (not string or null)", () => {
    const body = envelope({ request: { id: 42, idempotency_key: null } });
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });

  it("WebhookPayloadError when body is a JSON array, not an object", () => {
    const body = "[]";
    expect(() => constructEvent(body, header(body), SECRET, { now: NOW })).toThrow(
      WebhookPayloadError,
    );
  });
});
