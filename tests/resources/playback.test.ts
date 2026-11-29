/**
 * Protected playback, viewer progress, Vimeo-import, embed-domain and
 * billing-checkout surfaces on the wire: the URL each method posts to, the
 * snake_case body, how the answer is read, and the retry / Idempotency-Key
 * behaviour of the new writes. Bodies are matched, not compared whole.
 */

import { describe, expect, it, vi } from "vitest";

import { Transcodely } from "../../src/client.js";
import {
  InvalidRequestError,
  PreconditionError,
  RateLimitError,
  TranscodelyError,
} from "../../src/errors.js";
import { ImportMappingFormat, ImportSourceType } from "../../src/gen/transcodely/v1/import_pb.js";
import { ProgressExportStatus } from "../../src/gen/transcodely/v1/viewer_progress_report_pb.js";
import { QualityTier } from "../../src/gen/transcodely/v1/common_pb.js";
import type { LogEvent } from "../../src/transport/transport.js";

const BASE = "https://example.invalid";
const SECRET = "pss_aVeryRealLookingSecretThatMustNotLeak000000";
const TOKEN = "ptk_eyJhbGciOiJIUzI1NiJ9.eyJ2aWQiOiJ2aWRfMSJ9.c2lnbmF0dXJlLXRoYXQtbXVzdC1ub3QtbGVhaw";

const KEY = {
  id: "psk_a1b2c3d4e5f6g7",
  object: "playback_signing_key",
  app_id: "app_k1l2m3n4o5",
  name: "WordPress site",
  secret_hint: "0000",
  status: "active",
  created_at: "2026-12-01T10:00:00Z",
};

const PROGRESS = {
  id: "vpg_a1b2c3d4e5f6g7",
  object: "viewer_progress",
  app_id: "app_k1l2m3n4o5",
  video_id: "vid_a1b2c3d4e5f6g7",
  viewer_id: "user_8841",
  position_seconds: 412.5,
  played_seconds: 540,
  duration_seconds: 613,
  percent_played: 0.88,
  complete_threshold: 0.9,
  completed: false,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:05:00Z",
};

const EXPORT = {
  id: "pex_a1b2c3d4e5f6g7",
  object: "progress_export",
  app_id: "app_k1l2m3n4o5",
  status: "ready",
  tag: "course-1",
  row_count: "12",
  download_url: "https://example.invalid/export.csv",
  created_at: "2026-12-01T10:00:00Z",
};

interface Sent {
  url: string;
  body: Record<string, unknown>;
  headers: Headers;
}

type Answer = { status?: number; body: unknown; headers?: Record<string, string> };

/** A client whose fetch answers each call with the next queued answer (the last one repeats). */
function client(...answers: Answer[]): { client: Transcodely; sent: Sent[]; logs: LogEvent[] } {
  const sent: Sent[] = [];
  const logs: LogEvent[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({
      url: String(url),
      body: JSON.parse(new TextDecoder().decode(init!.body as Uint8Array)) as Record<string, unknown>,
      headers: init!.headers as Headers,
    });
    const a = answers[Math.min(sent.length - 1, answers.length - 1)]!;
    return new Response(JSON.stringify(a.body), {
      status: a.status ?? 200,
      headers: { "content-type": "application/json", ...(a.headers ?? {}) },
    });
  });
  return {
    client: new Transcodely({
      apiKey: "tk_test",
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      logger: (e) => logs.push(e),
    }),
    sent,
    logs,
  };
}

const ok = (body: unknown): Answer => ({ body });
const unavailable: Answer = {
  status: 503,
  body: { code: "unavailable", message: "try again" },
  headers: { "retry-after": "0" },
};
const url = (service: string, method: string) => `${BASE}/transcodely.v1.${service}/${method}`;

describe("client.playbackSigningKeys", () => {
  it("create posts the app and name and returns the key with its one-time secret", async () => {
    const { client: c, sent } = client(ok({ key: KEY, secret: SECRET }));
    const res = await c.playbackSigningKeys.create({ appId: "app_k1l2m3n4o5", name: "WordPress site" });
    expect(sent[0]!.url).toBe(url("PlaybackSigningKeyService", "Create"));
    expect(sent[0]!.body).toMatchObject({ app_id: "app_k1l2m3n4o5", name: "WordPress site" });
    expect(sent[0]!.headers.get("idempotency-key")).toBeTruthy();
    expect(res.key?.id).toBe("psk_a1b2c3d4e5f6g7");
    expect(res.key?.secretHint).toBe("0000");
    expect(res.secret).toBe(SECRET);
  });

  it("list returns the keys as one page", async () => {
    const { client: c, sent } = client(
      ok({ keys: [KEY, { ...KEY, id: "psk_old", status: "expiring", expires_at: "2026-12-02T10:00:00Z" }] }),
    );
    const page = await c.playbackSigningKeys.list();
    expect(sent[0]!.url).toBe(url("PlaybackSigningKeyService", "List"));
    expect(sent[0]!.headers.get("idempotency-key")).toBeNull();
    expect(page.items.map((k) => k.id)).toEqual(["psk_a1b2c3d4e5f6g7", "psk_old"]);
    expect(page.items[1]!.status).toBe("expiring");
    expect(page.nextCursor).toBeUndefined();
    const all: string[] = [];
    for await (const k of c.playbackSigningKeys.list().autoPage()) all.push(k.id);
    expect(all).toHaveLength(2);
    expect(sent).toHaveLength(2);
  });

  it("rotate sends expire_previous_in and returns the new key, its secret and the previous key", async () => {
    const { client: c, sent } = client(
      ok({
        key: { ...KEY, id: "psk_new", rotated_from: "psk_a1b2c3d4e5f6g7" },
        secret: SECRET,
        previous: { ...KEY, status: "expired", expires_at: "2026-12-01T10:00:00Z" },
      }),
    );
    const res = await c.playbackSigningKeys.rotate({ id: "psk_a1b2c3d4e5f6g7", expirePreviousIn: 0 });
    expect(sent[0]!.url).toBe(url("PlaybackSigningKeyService", "Rotate"));
    expect(sent[0]!.body).toMatchObject({ id: "psk_a1b2c3d4e5f6g7", expire_previous_in: 0 });
    expect(res.key?.rotatedFrom).toBe("psk_a1b2c3d4e5f6g7");
    expect(res.secret).toBe(SECRET);
    expect(res.previous?.status).toBe("expired");
  });

  it("delete returns the expired key", async () => {
    const { client: c, sent } = client(ok({ key: { ...KEY, status: "expired" } }));
    const key = await c.playbackSigningKeys.delete("psk_a1b2c3d4e5f6g7");
    expect(sent[0]!.url).toBe(url("PlaybackSigningKeyService", "Delete"));
    expect(sent[0]!.body).toEqual({ id: "psk_a1b2c3d4e5f6g7" });
    expect(key.status).toBe("expired");
  });

  it("create and rotate are not retried after a 503: one request, the error surfaces", async () => {
    for (const call of [
      (c: Transcodely) => c.playbackSigningKeys.create({ name: "x" }),
      (c: Transcodely) => c.playbackSigningKeys.rotate({ id: "psk_a1b2c3d4e5f6g7" }),
    ]) {
      const { client: c, sent } = client(unavailable, ok({ key: KEY, secret: SECRET }));
      const err = await call(c).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(TranscodelyError);
      expect((err as TranscodelyError).httpStatus).toBe(503);
      expect(sent).toHaveLength(1);
    }
  });

  it("create and rotate retry when the caller opts in, under one Idempotency-Key", async () => {
    const { client: c, sent } = client(unavailable, ok({ key: KEY, secret: SECRET }));
    const res = await c.playbackSigningKeys.rotate({ id: "psk_a1b2c3d4e5f6g7" }, { maxRetries: 2 });
    expect(res.secret).toBe(SECRET);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.headers.get("idempotency-key")).toBe(sent[1]!.headers.get("idempotency-key"));
    // An explicit `maxRetries: undefined` keeps the safe default.
    const second = client(unavailable, ok({ key: KEY, secret: SECRET }));
    await second.client.playbackSigningKeys.create({}, { maxRetries: undefined }).catch(() => undefined);
    expect(second.sent).toHaveLength(1);
  });

  it("delete keeps the default retry policy", async () => {
    const { client: c, sent } = client(unavailable, ok({ key: { ...KEY, status: "expired" } }));
    await c.playbackSigningKeys.delete("psk_a1b2c3d4e5f6g7");
    expect(sent).toHaveLength(2);
  });

  it("surfaces the new error codes from the error-code header", async () => {
    const { client: c } = client({
      status: 400,
      body: { code: "failed_precondition", message: "at most 5 playback signing keys per app" },
      headers: { "error-code": "playback_signing_key_limit_reached" },
    });
    const err = (await c.playbackSigningKeys.create().catch((e: unknown) => e)) as PreconditionError;
    expect(err).toBeInstanceOf(PreconditionError);
    expect(err.code).toBe("playback_signing_key_limit_reached");
  });

  it("never puts the secret or a token into an error, its dump, or a log event", async () => {
    const { client: c, logs } = client(ok({ key: KEY, secret: SECRET }), {
      status: 500,
      body: { code: "internal", message: "boom" },
    });
    await c.playbackSigningKeys.create();
    const tok = client(ok({ token: TOKEN, player_url: `https://play.example/v/vid_1?token=${TOKEN}` }));
    await tok.client.videos.createPlaybackToken({ videoId: "vid_a1b2c3d4e5f6g7" });
    const err = (await c.playbackSigningKeys.rotate({ id: "psk_a1b2c3d4e5f6g7" }).catch((e: unknown) => e)) as Error;
    const dump = [String(err), err.stack, JSON.stringify(err), JSON.stringify(logs), JSON.stringify(tok.logs)].join("\n");
    expect(logs.length).toBeGreaterThan(0);
    expect(dump).not.toContain(SECRET);
    expect(dump).not.toContain(TOKEN);
  });
});

describe("client.videos: playback tokens and viewer progress", () => {
  it("createPlaybackToken sends the token options in snake_case and returns the whole response", async () => {
    const { client: c, sent } = client(
      ok({ token: TOKEN, expires_at: "2026-12-01T14:00:00Z", player_url: `https://play.example/v/vid?token=${TOKEN}` }),
    );
    const res = await c.videos.createPlaybackToken({
      videoId: "vid_a1b2c3d4e5f6g7",
      viewerId: "user_8841",
      expiresIn: 14400,
      overlayText: "ana@example.com",
      maxResolution: "1080p",
      completeAt: 0.8,
    });
    expect(sent[0]!.url).toBe(url("VideoService", "CreatePlaybackToken"));
    expect(sent[0]!.body).toMatchObject({
      video_id: "vid_a1b2c3d4e5f6g7",
      viewer_id: "user_8841",
      expires_in: 14400,
      overlay_text: "ana@example.com",
      max_resolution: "1080p",
      complete_at: 0.8,
    });
    expect(res.token).toBe(TOKEN);
    expect(res.playerUrl).toContain("token=");
    expect(res.expiresAt?.toDate().toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });

  it("createPlaybackToken carries no Idempotency-Key, so a retried 503 yields a fresh token", async () => {
    const { client: c, sent } = client(unavailable, ok({ token: TOKEN, player_url: "" }));
    const res = await c.videos.createPlaybackToken({ videoId: "vid_a1b2c3d4e5f6g7" });
    expect(res.token).toBe(TOKEN);
    expect(sent).toHaveLength(2);
    for (const r of sent) expect(r.headers.get("idempotency-key")).toBeNull();
  });

  it("getViewerProgress returns the record with played_seconds / percent_played", async () => {
    const { client: c, sent } = client(ok({ progress: PROGRESS }));
    const p = await c.videos.getViewerProgress({ videoId: "vid_a1b2c3d4e5f6g7", viewerId: "user_8841" });
    expect(sent[0]!.url).toBe(url("VideoService", "GetViewerProgress"));
    expect(sent[0]!.body).toEqual({ video_id: "vid_a1b2c3d4e5f6g7", viewer_id: "user_8841" });
    expect(p.playedSeconds).toBe(540);
    expect(p.percentPlayed).toBe(0.88);
    expect(p.completeThreshold).toBe(0.9);
    expect(p.positionSeconds).toBe(412.5);
  });

  it("getViewerProgress surfaces viewer_progress_not_found", async () => {
    const { client: c } = client({
      status: 404,
      body: { code: "not_found", message: "no progress" },
      headers: { "error-code": "viewer_progress_not_found" },
    });
    const err = (await c.videos
      .getViewerProgress({ videoId: "vid_a1b2c3d4e5f6g7", viewerId: "u" })
      .catch((e: unknown) => e)) as TranscodelyError;
    expect(err.httpStatus).toBe(404);
    expect(err.code).toBe("viewer_progress_not_found");
  });

  it("listViewerProgress auto-pages on page_token", async () => {
    const { client: c, sent } = client(
      ok({ progress: [PROGRESS], next_page_token: "tok2" }),
      ok({ progress: [{ ...PROGRESS, id: "vpg_2", completed: true }] }),
    );
    const ids: string[] = [];
    for await (const p of c.videos.listViewerProgress({ tag: "course-1", pageSize: 1, completed: true }).autoPage()) {
      ids.push(p.id);
    }
    expect(ids).toEqual(["vpg_a1b2c3d4e5f6g7", "vpg_2"]);
    expect(sent[0]!.url).toBe(url("VideoService", "ListViewerProgress"));
    expect(sent[0]!.body).toMatchObject({ tag: "course-1", page_size: 1, completed: true });
    expect(sent[0]!.body.page_token).toBeUndefined();
    expect(sent[1]!.body).toMatchObject({ tag: "course-1", page_token: "tok2" });
  });

  it("deleteViewerData returns deleted_count", async () => {
    const { client: c, sent } = client(ok({ deleted_count: 7 }));
    const res = await c.videos.deleteViewerData({ viewerId: "user_8841" });
    expect(sent[0]!.url).toBe(url("VideoService", "DeleteViewerData"));
    expect(sent[0]!.body).toMatchObject({ viewer_id: "user_8841" });
    expect(sent[0]!.headers.get("idempotency-key")).toBeTruthy();
    expect(res.deletedCount).toBe(7);
  });

  it("summarizeViewerProgress returns the summary and carries no Idempotency-Key (it is a read)", async () => {
    const { client: c, sent } = client(
      unavailable,
      ok({
        summary: {
          object: "viewer_progress_summary",
          video_count: 2,
          viewer_count: 3,
          viewers_completed_all: 1,
          videos: [{ video_id: "vid_a", title: "Intro", viewers: 3, completed: 2, average_percent_played: 0.7 }],
        },
      }),
    );
    const s = await c.videos.summarizeViewerProgress({ videoIds: ["vid_a", "vid_b"] });
    expect(sent[0]!.url).toBe(url("VideoService", "SummarizeViewerProgress"));
    expect(sent[0]!.body).toMatchObject({ video_ids: ["vid_a", "vid_b"] });
    expect(sent).toHaveLength(2);
    for (const r of sent) expect(r.headers.get("idempotency-key")).toBeNull();
    expect(s.viewersCompletedAll).toBe(1);
    expect(s.videos[0]!.averagePercentPlayed).toBe(0.7);
  });

  it("createProgressExport and getProgressExport return the export", async () => {
    const { client: c, sent } = client(ok({ export: { ...EXPORT, status: "pending" } }), ok({ export: EXPORT }));
    const created = await c.videos.createProgressExport({ tag: "course-1" });
    expect(sent[0]!.url).toBe(url("VideoService", "CreateProgressExport"));
    expect(sent[0]!.body).toMatchObject({ tag: "course-1" });
    expect(created.status).toBe(ProgressExportStatus.PENDING);
    const got = await c.videos.getProgressExport("pex_a1b2c3d4e5f6g7");
    expect(sent[1]!.url).toBe(url("VideoService", "GetProgressExport"));
    expect(sent[1]!.body).toEqual({ id: "pex_a1b2c3d4e5f6g7" });
    expect(got.status).toBe(ProgressExportStatus.READY);
    expect(got.rowCount).toBe(12n);
    expect(got.downloadUrl).toBe("https://example.invalid/export.csv");
  });

  it("progress_export_rate_limited (429) is retried, because its code contains rate_limit", async () => {
    // Pins today's rule (train 1): a 429 whose code contains "rate_limit" is
    // retried. The API answers this one with resource_exhausted, so the SDK
    // spends its retries before surfacing it; the cap is per hour, so they
    // are refused the same way.
    const limited: Answer = {
      status: 429,
      body: { code: "resource_exhausted", message: "at most 5 progress exports per app per hour" },
      headers: { "error-code": "progress_export_rate_limited", "retry-after": "0" },
    };
    const { client: c, sent } = client(limited);
    const err = (await c.videos
      .createProgressExport({ tag: "course-1" }, { maxRetries: 2 })
      .catch((e: unknown) => e)) as RateLimitError;
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.code).toBe("progress_export_rate_limited");
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((s) => s.headers.get("idempotency-key"))).size).toBe(1);
  });
});

describe("client.imports: Vimeo source (not available yet)", () => {
  const ACCESS_TOKEN = "vimeo-access-token-that-must-not-leak";

  it("preview sends the Vimeo source, carries no Idempotency-Key, and returns the preview", async () => {
    const { client: c, sent } = client(
      ok({
        preview: {
          account: { id: "123", name: "Ana", plan: "pro" },
          counts: { videos: 2, importable: 1, not_importable: { no_download_access: 1 } },
          videos: [{ source_id: "1", title: "A", importable: false, reason: "no_download_access" }],
        },
      }),
    );
    const p = await c.imports.preview({
      source: { type: ImportSourceType.VIMEO, vimeo: { accessToken: ACCESS_TOKEN, folderIds: ["42"] } },
    });
    expect(sent[0]!.url).toBe(url("ImportService", "Preview"));
    expect(sent[0]!.body).toMatchObject({
      source: { type: "vimeo", vimeo: { access_token: ACCESS_TOKEN, folder_ids: ["42"] } },
    });
    expect(sent[0]!.headers.get("idempotency-key")).toBeNull();
    expect(p.account?.name).toBe("Ana");
    expect(p.counts?.notImportable).toEqual({ no_download_access: 1 });
  });

  it("the not-available refusal surfaces as InvalidRequestError without the access token", async () => {
    const { client: c, logs } = client({
      status: 400,
      body: {
        code: "invalid_argument",
        message: "Vimeo import is not available yet.",
        details: [
          {
            type: "transcodely.v1.ErrorDetails",
            debug: {
              code: "validation_error",
              field_violations: [{ field: "source.type", description: "[parameter_unsupported] Vimeo import is not available yet." }],
            },
          },
        ],
      },
      headers: { "error-code": "parameter_unsupported" },
    });
    const err = (await c.imports
      .updateSourceCredentials({ id: "imp_a1b2c3d4e5f6", vimeo: { accessToken: ACCESS_TOKEN } })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(err).toBeInstanceOf(InvalidRequestError);
    expect(err.message).toBe("Vimeo import is not available yet.");
    expect(err.errors[0]!.field).toBe("source.type");
    const dump = [String(err), err.stack, JSON.stringify(err), JSON.stringify(err.raw), JSON.stringify(logs)].join("\n");
    expect(dump).not.toContain(ACCESS_TOKEN);
  });

  it("updateSourceCredentials posts the token and returns the import", async () => {
    const { client: c, sent } = client(ok({ import: { id: "imp_a1b2c3d4e5f6", object: "import" } }));
    const imp = await c.imports.updateSourceCredentials({ id: "imp_a1b2c3d4e5f6", vimeo: { accessToken: ACCESS_TOKEN } });
    expect(sent[0]!.url).toBe(url("ImportService", "UpdateSourceCredentials"));
    expect(sent[0]!.body).toMatchObject({ id: "imp_a1b2c3d4e5f6", vimeo: { access_token: ACCESS_TOKEN } });
    expect(imp.id).toBe("imp_a1b2c3d4e5f6");
  });

  it("exportMapping sends the format and returns the file bytes; no Idempotency-Key", async () => {
    const csv = "source_id,video_id\n1,vid_a\n";
    const { client: c, sent } = client(
      ok({ content_type: "text/csv", filename: "imp_a1b2c3d4e5f6.csv", content: Buffer.from(csv).toString("base64") }),
    );
    const res = await c.imports.exportMapping({ id: "imp_a1b2c3d4e5f6", format: ImportMappingFormat.CSV });
    expect(sent[0]!.url).toBe(url("ImportService", "ExportMapping"));
    expect(sent[0]!.body).toMatchObject({ id: "imp_a1b2c3d4e5f6", format: "csv" });
    expect(sent[0]!.headers.get("idempotency-key")).toBeNull();
    expect(res.filename).toBe("imp_a1b2c3d4e5f6.csv");
    expect(new TextDecoder().decode(res.content)).toBe(csv);
  });
});

describe("client.apps: effective limits and embed domains", () => {
  it("getEffectiveLimits reads effective_limits from AppService.Get", async () => {
    const { client: c, sent } = client(
      ok({
        app: { id: "app_k1l2m3n4o5" },
        effective_limits: { max_output_duration_seconds: 300, allowed_quality_tiers: ["economy", "standard"], free_tier: true },
      }),
    );
    const limits = await c.apps.getEffectiveLimits("app_k1l2m3n4o5");
    expect(sent[0]!.url).toBe(url("AppService", "Get"));
    expect(sent[0]!.body).toEqual({ id: "app_k1l2m3n4o5" });
    expect(limits?.maxOutputDurationSeconds).toBe(300);
    expect(limits?.allowedQualityTiers).toEqual([QualityTier.ECONOMY, QualityTier.STANDARD]);
    expect(limits?.freeTier).toBe(true);
  });

  it("getEffectiveLimits is undefined when the API could not read them", async () => {
    const { client: c } = client(ok({ app: { id: "app_k1l2m3n4o5" } }));
    expect(await c.apps.getEffectiveLimits("app_k1l2m3n4o5")).toBeUndefined();
  });

  it("updateHostingConfig passes allowed_embed_domains and clear_allowed_embed_domains through", async () => {
    const { client: c, sent } = client(ok({ app: { id: "app_k1l2m3n4o5" } }), ok({ app: { id: "app_k1l2m3n4o5" } }));
    await c.apps.updateHostingConfig({
      id: "app_k1l2m3n4o5",
      hostingConfig: { allowedEmbedDomains: ["example.com", "*.example.com"] },
    });
    expect(sent[0]!.url).toBe(url("AppService", "UpdateHostingConfig"));
    expect(sent[0]!.body).toMatchObject({
      id: "app_k1l2m3n4o5",
      hosting_config: { allowed_embed_domains: ["example.com", "*.example.com"] },
    });
    await c.apps.updateHostingConfig({ id: "app_k1l2m3n4o5", clearAllowedEmbedDomains: true });
    expect(sent[1]!.body).toMatchObject({ id: "app_k1l2m3n4o5", clear_allowed_embed_domains: true });
  });

  it("App.hosting_config.allowed_embed_domains and Video.truncation decode", async () => {
    const { client: c } = client(
      ok({ app: { id: "app_k1l2m3n4o5", hosting_config: { allowed_embed_domains: ["learn.example.co.uk"] } } }),
      ok({
        video: {
          id: "vid_a1b2c3d4e5f6g7",
          truncation: { reason: "free_tier_limit", source_duration_seconds: 900, encoded_duration_seconds: 300 },
        },
      }),
    );
    const app = await c.apps.get("app_k1l2m3n4o5");
    expect(app.hostingConfig?.allowedEmbedDomains).toEqual(["learn.example.co.uk"]);
    const v = await c.videos.get("vid_a1b2c3d4e5f6g7");
    expect(v.truncation?.sourceDurationSeconds).toBe(900);
    expect(v.truncation?.encodedDurationSeconds).toBe(300);
    expect(v.truncation?.reason).toBe(1); // VIDEO_TRUNCATION_REASON_FREE_TIER_LIMIT
  });
});

describe("client.billing.createBillingSession", () => {
  it("returns the checkout when billing setup is incomplete", async () => {
    const { client: c, sent } = client(
      ok({ checkout: { object: "billing_checkout_session", url: "https://pay.example/c/1", expires_at: "2026-12-01T11:00:00Z" } }),
    );
    const res = await c.billing.createBillingSession();
    expect(sent[0]!.url).toBe(url("BillingService", "CreateBillingPortalSession"));
    expect(res.session).toBeUndefined();
    expect(res.checkout?.url).toBe("https://pay.example/c/1");
  });

  it("returns the portal session when billing setup is complete", async () => {
    const { client: c } = client(ok({ session: { url: "https://pay.example/p/1" } }));
    const res = await c.billing.createBillingSession();
    expect(res.checkout).toBeUndefined();
    expect(res.session?.url).toBe("https://pay.example/p/1");
  });

  it("surfaces billing_setup_unavailable (503, retried like any 5xx, then thrown)", async () => {
    const { client: c, sent } = client({
      status: 503,
      body: { code: "unavailable", message: "We could not finish setting up billing for your organization." },
      headers: { "error-code": "billing_setup_unavailable", "retry-after": "0" },
    });
    const err = (await c.billing.createBillingSession({ maxRetries: 1 }).catch((e: unknown) => e)) as TranscodelyError;
    expect(err.httpStatus).toBe(503);
    expect(err.code).toBe("billing_setup_unavailable");
    expect(sent).toHaveLength(2);
  });
});
