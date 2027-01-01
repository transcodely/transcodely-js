import type { PartialMessage } from "@bufbuild/protobuf";

import { VideoService } from "../gen/transcodely/v1/video_connect.js";
import {
  AbortMultipartUploadRequest,
  CompleteMultipartUploadRequest,
  CompleteUploadRequest,
  CreateFromUrlRequest,
  CreateMultipartUploadRequest,
  CreateUploadRequest,
  DeleteCaptionStyleRequest,
  DeleteVideoRequest,
  type FreeTrial,
  GenerateHighlightsRequest,
  GenerateInsightsRequest,
  GetFreeTrialRequest,
  GetMultipartUploadRequest,
  GetPlaybackSeriesRequest,
  type GetPlaybackSeriesResponse,
  GetSeoMarkupRequest,
  type GetSeoMarkupResponse,
  GetStatsRequest,
  type GetStatsResponse,
  GetUploadPartUrlsRequest,
  GetUsageRequest,
  GetSourceDownloadUrlRequest,
  type GetSourceDownloadUrlResponse,
  GetVideoRequest,
  ListTopVideosRequest,
  type ListTopVideosResponse,
  ListVideosRequest,
  RestyleCaptionsRequest,
  type RestyleCaptionsResponse,
  SetDefaultCaptionStyleRequest,
  TranslateCaptionsRequest,
  type TranslateCaptionsResponse,
  UpdateVideoRequest,
  type CreateTextTrackResponse,
  type Video,
  type VideoHighlight,
  type VideoTextTrack,
  WatchVideoRequest,
  type WatchVideoResponse,
} from "../gen/transcodely/v1/video_pb.js";
import type { TranscriptInsights } from "../gen/transcodely/v1/subtitles_pb.js";
import {
  CompleteTextTrackUploadRequest,
  CreateTextTrackRequest,
  DeleteTextTrackRequest,
} from "../gen/transcodely/v1/video_text_track_pb.js";
import {
  CreatePlaybackTokenRequest,
  type CreatePlaybackTokenResponse,
} from "../gen/transcodely/v1/playback_pb.js";
import {
  DeleteViewerDataRequest,
  type DeleteViewerDataResponse,
  GetViewerProgressRequest,
  ListViewerProgressRequest,
  type ViewerProgress,
} from "../gen/transcodely/v1/viewer_progress_pb.js";
import {
  CreateProgressExportRequest,
  GetProgressExportRequest,
  type ProgressExport,
  SummarizeViewerProgressRequest,
  type ViewerProgressSummary,
} from "../gen/transcodely/v1/viewer_progress_report_pb.js";

import { Page } from "../pagination.js";
import { watch } from "../streaming.js";
import { VideoFailedError } from "../errors.js";
import { verdict, waitFor, type Verdict, type WaitOptions } from "./wait.js";
import type { CallOptions, Transport } from "../transport/transport.js";

/**
 * Statuses a video does not come back from to `ready`. "uploaded" is final:
 * an upload with processing NONE is stored and never encoded.
 */
const VIDEO_FAILED = ["error", "archived", "deleted", "uploaded"];

/** Page size `videos.list` sends when the caller sets none (the default the other lists use). */
const DEFAULT_VIDEO_PAGE_SIZE = 20;

function judgeVideo(video: Video): Verdict<Video> {
  if (video.status === "ready") return { done: video };
  if (!VIDEO_FAILED.includes(video.status)) return undefined;
  return verdict(
    new VideoFailedError({
      message:
        video.errorMessage ??
        (video.status === "uploaded"
          ? `Video ${video.id} was uploaded with processing none and will not become ready`
          : `Video ${video.id} is ${video.status}`),
      video,
    }),
  );
}

async function* mapVideos(events: AsyncIterable<WatchVideoResponse>): AsyncIterable<Video | undefined> {
  for await (const e of events) yield e.video;
}

export class Videos {
  constructor(private readonly transport: Transport) {}

  createUpload(req: PartialMessage<CreateUploadRequest>, opts?: CallOptions) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.createUpload,
      new CreateUploadRequest(req),
      opts,
    );
  }

  completeUpload(req: PartialMessage<CompleteUploadRequest>, opts?: CallOptions) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.completeUpload,
      new CompleteUploadRequest(req),
      opts,
    );
  }

  /** Create a hosted video from a publicly-reachable http(s) URL in one call —
   * no separate upload step. Returns the video in "processing" status; the
   * app must have managed hosting enabled. Playback/embed URLs populate once
   * the video reaches "ready" (subscribe to `video.ready` or `watch`). */
  async createFromUrl(
    req: PartialMessage<CreateFromUrlRequest>,
    opts?: CallOptions,
  ): Promise<Video> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.createFromUrl,
      new CreateFromUrlRequest(req),
      opts,
    );
    return res.video!;
  }

  createMultipartUpload(
    req: PartialMessage<CreateMultipartUploadRequest>,
    opts?: CallOptions,
  ) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.createMultipartUpload,
      new CreateMultipartUploadRequest(req),
      opts,
    );
  }

  getUploadPartUrls(req: PartialMessage<GetUploadPartUrlsRequest>, opts?: CallOptions) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getUploadPartUrls,
      new GetUploadPartUrlsRequest(req),
      opts,
    );
  }

  /**
   * Get an open multipart upload with the parts the storage bucket already
   * holds, so a client that lost its state can upload only what is missing and
   * then complete. `uploadId` is optional; the response carries it. An upload
   * that is not open (completed, aborted or expired) throws a `NotFoundError`.
   */
  getMultipartUpload(req: PartialMessage<GetMultipartUploadRequest>, opts?: CallOptions) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getMultipartUpload,
      new GetMultipartUploadRequest(req),
      opts,
    );
  }

  completeMultipartUpload(
    req: PartialMessage<CompleteMultipartUploadRequest>,
    opts?: CallOptions,
  ) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.completeMultipartUpload,
      new CompleteMultipartUploadRequest(req),
      opts,
    );
  }

  abortMultipartUpload(
    req: PartialMessage<AbortMultipartUploadRequest>,
    opts?: CallOptions,
  ) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.abortMultipartUpload,
      new AbortMultipartUploadRequest(req),
      opts,
    );
  }

  async get(id: string, opts?: CallOptions): Promise<Video> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.get,
      new GetVideoRequest({ id }),
      opts,
    );
    return res.video!;
  }

  /**
   * List videos. Uses `pageSize` / `pageToken` instead of standard pagination.
   * `pageSize` is 0 to 100, where 0 or unset means the default of 20. `.autoPage()` passes the server's `nextPageToken` back unchanged
   * and stops when it comes back empty.
   *
   * Narrow with `status`, `query` (case-insensitive substring of the title,
   * description or a tag), `tags` (every one must match, exactly) and
   * `visibility`; sort with `orderBy` (a `VideoListOrder`, newest first
   * when unset). A page token is only valid with the filters and order it was
   * issued for. Servers older than API 5.54 ignore `query`, `tags`,
   * `visibility` and `orderBy`.
   */
  list(req: PartialMessage<ListVideosRequest> = {}, opts?: CallOptions): Page<Video> {
    return new Page<Video>(async (cursor) => {
      const proto = new ListVideosRequest(req);
      // The server reads 0 as its default (20), but servers before API 5.54
      // refused 0, so an unset page size is still sent explicitly as 20.
      if (!proto.pageSize) proto.pageSize = DEFAULT_VIDEO_PAGE_SIZE;
      if (cursor !== undefined) proto.pageToken = cursor;
      const res = await this.transport.unary(
        VideoService,
        VideoService.methods.list,
        proto,
        opts,
      );
      return { items: res.videos, nextCursor: res.nextPageToken || undefined };
    });
  }

  async update(req: PartialMessage<UpdateVideoRequest>, opts?: CallOptions): Promise<Video> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.update,
      new UpdateVideoRequest(req),
      opts,
    );
    return res.video!;
  }

  async delete(id: string, opts?: CallOptions): Promise<void> {
    await this.transport.unary(
      VideoService,
      VideoService.methods.delete,
      new DeleteVideoRequest({ id }),
      opts,
    );
  }

  watch(
    id: string,
    opts: { signal?: AbortSignal; includeHeartbeats?: boolean } = {},
  ): AsyncIterable<WatchVideoResponse> {
    return watch<WatchVideoResponse>(
      (signal) =>
        this.transport.stream(
          VideoService,
          VideoService.methods.watch,
          new WatchVideoRequest({ id }),
          { signal },
        ),
      {
        includeHeartbeats: opts.includeHeartbeats,
        signal: opts.signal,
        isHeartbeat: (event) => event.eventType === "heartbeat",
      },
    );
  }

  /**
   * Resolves with the video once it is `ready` to play. Rejects with
   * `VideoFailedError` (carrying the video; its message is the video's
   * `errorMessage`) when it is `error`, `archived`, `deleted` or `uploaded`
   * (an upload with processing NONE is never encoded), and with
   * `WaitTimeoutError` after `timeoutMs`. Follows the Watch stream, and polls
   * `get` every `pollIntervalMs` when the stream cannot be used.
   */
  waitUntilReady(id: string, opts: WaitOptions = {}): Promise<Video> {
    return waitFor<Video>(
      {
        what: `Video ${id}`,
        watch: (signal) => mapVideos(this.watch(id, { signal })),
        get: (signal) => this.get(id, { signal }),
        judge: judgeVideo,
      },
      opts,
    );
  }

  getUsage(req: PartialMessage<GetUsageRequest> = {}, opts?: CallOptions) {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getUsage,
      new GetUsageRequest(req),
      opts,
    );
  }

  /** Get playback analytics for a single video: plays, watch time, and unique
   * viewers aggregated per UTC day, plus range totals. Stats come from a
   * best-effort playback beacon rolled up hourly, so recent activity may lag by
   * up to an hour. Returns the full response (`daily` rows + `totals`). */
  async getStats(
    req: PartialMessage<GetStatsRequest>,
    opts?: CallOptions,
  ): Promise<GetStatsResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getStats,
      new GetStatsRequest(req),
      opts,
    );
  }

  /** List an app's top videos ranked by plays over a date range. Returns the
   * full response (`items`). */
  async listTopVideos(
    req: PartialMessage<ListTopVideosRequest> = {},
    opts?: CallOptions,
  ): Promise<ListTopVideosResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.listTopVideos,
      new ListTopVideosRequest(req),
      opts,
    );
  }

  /**
   * Ready-to-paste SEO markup for a hosted video, built for YOUR watch page
   * (`watchUrl`, absolute https): schema.org VideoObject JSON-LD (with chapter
   * Clip key moments when insights are ready), a video-sitemap `<url>` entry,
   * and a server-renderable HTML fragment with the summary, key points,
   * chapter links and the full transcript. Every string is escaped for its
   * context; paste it as-is.
   */
  async getSeoMarkup(
    req: PartialMessage<GetSeoMarkupRequest>,
    opts?: CallOptions,
  ): Promise<GetSeoMarkupResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getSeoMarkup,
      new GetSeoMarkupRequest(req),
      opts,
    );
  }

  /**
   * Generate AI insights (title suggestions, summary, key points, chapters,
   * questions, key terms, highlights, topics) from a hosted video's existing
   * AI captions, without transcribing again. Returns the TranscriptInsights
   * entry in "pending"; it also appears on `video.insights`, and
   * `video.insights.ready` or `video.insights.failed` fires when it finishes.
   * Billed EUR 0.05 per video plus EUR 0.005 per minute of source, charged
   * only when the insights become ready.
   *
   * While an entry for the same video and language is pending, the call
   * returns that entry and bills nothing new. Pass `language` when the video
   * has several AI caption tracks. A video without AI captions is refused with
   * failed_precondition (code captions_required).
   */
  async generateInsights(
    req: PartialMessage<GenerateInsightsRequest>,
    opts?: CallOptions,
  ): Promise<TranscriptInsights> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.generateInsights,
      new GenerateInsightsRequest(req),
      opts,
    );
    return res.insights!;
  }

  /**
   * Cut highlight clips from a hosted video: up to `config.maxCount` short
   * MP4s (default 5) around the quotes its ready AI insights picked. Returns
   * the highlights in "pending"; they also appear on `video.highlights`, and
   * `video.highlights.ready` (or `video.highlights.failed`, when none could be
   * rendered) fires once every one has finished.
   *
   * Each clip is its own clip job on the video, billed as its rendered
   * (clipped) minutes at your effective encoding rate, with no processing fee.
   * While any highlight of the video is pending, the call returns the current
   * set and bills nothing new; once all are ready or failed, a new call
   * replaces them. A video without ready insights is refused with
   * failed_precondition (code highlights_require_insights).
   */
  async generateHighlights(
    req: PartialMessage<GenerateHighlightsRequest>,
    opts?: CallOptions,
  ): Promise<VideoHighlight[]> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.generateHighlights,
      new GenerateHighlightsRequest(req),
      opts,
    );
    return res.highlights;
  }

  /**
   * Translate a hosted video's existing AI captions into other languages
   * without transcribing again. Creates one captions-only job on the video
   * that writes, per target language, a caption track, its transcript
   * renditions and (on HLS) a caption rendition in the manifest; with
   * `includeInsights` (default true) the ready insights in the source
   * language are translated too and appear as one more `video.insights` entry
   * per language. The response names the job, the normalized source and
   * target languages, the estimated fee, and any target already carried by
   * an earlier, still-running job (`inFlight`; those are not requested again).
   *
   * Billed as the `captions_translation` fee: EUR 0.02 per source minute per
   * language, at least EUR 0.05 per language, only for languages actually delivered. Pass `sourceLanguage`
   * when the video has several AI caption tracks. A video without AI captions
   * is refused with failed_precondition (code captions_required); deployments
   * without the feature refuse it with `parameter_unsupported`.
   */
  async translateCaptions(
    req: PartialMessage<TranslateCaptionsRequest>,
    opts?: CallOptions,
  ): Promise<TranslateCaptionsResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.translateCaptions,
      new TranslateCaptionsRequest(req),
      opts,
    );
  }

  /**
   * Re-cut a hosted video's existing AI captions into cues of a new
   * `CueStyle` without transcribing again: the words and their timings come
   * from the track's stored transcript, only their grouping into cues
   * changes. Creates a captions-only job on the video (`jobId` in the
   * response). A language keeps one caption track per style
   * (`VideoTextTrack.styleVariant`): when it has no track in the requested
   * style yet the job adds one next to the existing styles (`addsVariant` in
   * the response), not the default unless `makeDefault` is set; otherwise
   * that style's track is re-cut in place. Insights are kept, and
   * translations keep their old cues until translated again.
   *
   * Free: no captions, translation or processing fee. Pass `language` when the
   * video has several AI caption tracks; leave `cueStyle` unset to re-cut into
   * the app's current default. Refused with failed_precondition (code
   * captions_required, insights_transcript_unavailable or
   * captions_job_in_flight) when there is nothing to restyle or a captions job
   * of that language is still running.
   */
  async restyleCaptions(
    req: PartialMessage<RestyleCaptionsRequest>,
    opts?: CallOptions,
  ): Promise<RestyleCaptionsResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.restyleCaptions,
      new RestyleCaptionsRequest(req),
      opts,
    );
  }

  /**
   * Make another of a language's caption styles (`styleVariant`: compact,
   * standard or long) its default: the style players select for the
   * language and the one labelled with the language name alone
   * (`VideoTextTrack.isDefault`). The previous default stays available under
   * "<language> (<style>)". For a video that streams as HLS the master
   * playlist is rewritten and purged from the CDN. Translations of the
   * language become stale (`VideoTextTrack.stale`) until translated again.
   * Free. Returns the video with its text tracks as they are now.
   *
   * Setting the current default again succeeds and changes nothing. Refused
   * with not_found when the video has no AI caption track of that language in
   * that style, with failed_precondition (code captions_job_in_flight) while a
   * captions job of the language is running, and with unavailable (code
   * translation_busy or caption_manifest_busy) when the same request can be
   * retried after a few seconds.
   */
  async setDefaultCaptionStyle(
    req: PartialMessage<SetDefaultCaptionStyleRequest>,
    opts?: CallOptions,
  ): Promise<Video> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.setDefaultCaptionStyle,
      new SetDefaultCaptionStyleRequest(req),
      opts,
    );
    return res.video!;
  }

  /**
   * Remove one style (`styleVariant`) of a language's AI captions: the caption
   * track, its entry in the video's HLS master playlist (purged from the CDN)
   * and its files. The language's default style cannot be removed, which also
   * keeps a language's only style: make another style the default first with
   * `setDefaultCaptionStyle`. Free. Returns the video with its text tracks as
   * they are now.
   *
   * Refused with not_found when the video has no AI caption track of that
   * language in that style, with invalid_argument (code parameter_invalid)
   * when that track is the language's default, and with the same
   * captions_job_in_flight, translation_busy and caption_manifest_busy
   * refusals as `setDefaultCaptionStyle`.
   */
  async deleteCaptionStyle(
    req: PartialMessage<DeleteCaptionStyleRequest>,
    opts?: CallOptions,
  ): Promise<Video> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.deleteCaptionStyle,
      new DeleteCaptionStyleRequest(req),
      opts,
    );
    return res.video!;
  }

  /**
   * Get the caller's organization's free captions trial: one video with AI
   * captions and AI insights at no charge. `status` is `AVAILABLE` when the
   * next upload or URL-ingest with `freeTrial` set will take it, `USED` once a
   * video has (`videoId`; a failed trial video hands it back), or
   * `UNAVAILABLE` with `unavailableReason` saying why. `maxDurationSeconds`
   * and `maxUploadBytes` give the trial's limits.
   */
  async getFreeTrial(opts?: CallOptions): Promise<FreeTrial> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.getFreeTrial,
      new GetFreeTrialRequest(),
      opts,
    );
    return res.freeTrial!;
  }

  /**
   * Attach a caption file you already have (SubRip or WebVTT, at most 5 MB) to
   * a hosted video as a text track. Free. The app's managed hosting must be on.
   *
   * With `source: { source: { case: "url", value } }` the file is downloaded
   * and attached during the call, and the track comes back "ready". With
   * `source: { source: { case: "upload", value: { sizeBytes } } }` the track
   * is "processing" and the response carries `uploadUrl`, signed for exactly
   * that many bytes: PUT the file there, then call
   * {@link Videos.completeTextTrackUpload}. The full response is returned
   * because `uploadUrl` and `uploadUrlExpiresAt` ride on it.
   *
   * Refused with invalid_argument (code text_track_invalid, or
   * text_track_too_large over 5 MB); with already_exists when the video has an
   * uploaded track of that language and kind and `replace` is false; with
   * failed_precondition when hosting is off or the video is not ready or
   * processing.
   */
  createTextTrack(
    req: PartialMessage<CreateTextTrackRequest>,
    opts?: CallOptions,
  ): Promise<CreateTextTrackResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.createTextTrack,
      new CreateTextTrackRequest(req),
      opts,
    );
  }

  /**
   * Finish a track created with an upload source once its file has been PUT
   * to `uploadUrl`: the file is checked and attached, and the track is
   * returned "ready". A refused file marks the track "failed" and returns the
   * same text_track_invalid or text_track_too_large error; a file that was
   * never uploaded is refused with failed_precondition (code
   * text_track_upload_missing) and the track stays "processing", so the upload
   * can be retried.
   */
  async completeTextTrackUpload(
    req: PartialMessage<CompleteTextTrackUploadRequest>,
    opts?: CallOptions,
  ): Promise<VideoTextTrack> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.completeTextTrackUpload,
      new CompleteTextTrackUploadRequest(req),
      opts,
    );
    return res.textTrack!;
  }

  /**
   * Remove a track attached with {@link Videos.createTextTrack}: its entry in
   * the video's HLS master playlist (purged from the CDN), the track and its
   * files. Free. AI caption styles are removed with `deleteCaptionStyle`
   * instead; any other track is not_found (code text_track_not_found).
   * Returns the video with its text tracks as they are now.
   */
  async deleteTextTrack(
    req: PartialMessage<DeleteTextTrackRequest>,
    opts?: CallOptions,
  ): Promise<Video> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.deleteTextTrack,
      new DeleteTextTrackRequest(req),
      opts,
    );
    return res.video!;
  }

  // ---------------------------------------------------------------------------
  // Protected playback and viewer progress
  // ---------------------------------------------------------------------------

  /**
   * Mint a playback token that lets one viewer watch this video in the hosted
   * player, including a private video. Returns the whole response: `token`
   * (`ptk_…`), `expiresAt`, and `playerUrl`, the player page with the token,
   * ready to use as an iframe src. Call it from your server, never from a
   * browser.
   *
   * `expiresIn` is 60 to 86400 seconds (default 14400, 4 hours); `viewerId`
   * (your own opaque id for the viewer, 1 to 128 characters, no control
   * characters) enables viewer progress; `overlayText` (1 to 80 characters),
   * `maxResolution` and `completeAt` (0.1 to 1.0, default 0.9) are optional.
   * Signed with the app's newest active playback signing key; an app without
   * one gets a key created first (its secret is never shown). Tokens are not
   * stored and cannot be revoked one by one: rotate the signing key.
   *
   * {@link signPlaybackToken} makes the same token locally, with no network
   * call. The token and `playerUrl` are credentials: do not log them.
   * Sent without an Idempotency-Key: a retry after a lost response simply
   * mints a fresh token.
   */
  createPlaybackToken(
    req: PartialMessage<CreatePlaybackTokenRequest>,
    opts?: CallOptions,
  ): Promise<CreatePlaybackTokenResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.createPlaybackToken,
      new CreatePlaybackTokenRequest(req),
      opts,
    );
  }

  /**
   * One viewer's progress through one video in the hosted player: position,
   * seconds played (`playedSeconds`), share played (`percentPlayed`) and
   * completion. Recorded only for player pages opened with a playback token
   * that carries a viewer id. Refused with not_found (code
   * `viewer_progress_not_found`) when nothing has been recorded yet.
   */
  async getViewerProgress(
    req: PartialMessage<GetViewerProgressRequest>,
    opts?: CallOptions,
  ): Promise<ViewerProgress> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.getViewerProgress,
      new GetViewerProgressRequest(req),
      opts,
    );
    return res.progress!;
  }

  /**
   * Progress records in the app, most recently updated first: one viewer's
   * (`viewerId`), every viewer's of one video (`videoId`), or every viewer's
   * of the videos carrying a tag (`tag`). Exactly one of the three is
   * required; `completed` and `updatedAfter` narrow the list. Uses
   * `pageSize` / `pageToken` like {@link Videos.list}; `.autoPage()` walks
   * every page. A record still being played can move between pages during a
   * walk; for a consistent copy use {@link Videos.createProgressExport}.
   */
  listViewerProgress(
    req: PartialMessage<ListViewerProgressRequest>,
    opts?: CallOptions,
  ): Page<ViewerProgress> {
    return new Page<ViewerProgress>(async (cursor) => {
      const proto = new ListViewerProgressRequest(req);
      if (cursor !== undefined) proto.pageToken = cursor;
      const res = await this.transport.unary(
        VideoService,
        VideoService.methods.listViewerProgress,
        proto,
        opts,
      );
      return { items: res.progress, nextCursor: res.nextPageToken || undefined };
    });
  }

  /**
   * Delete every progress record of one viewer in the app, for an erasure
   * request. Returns the whole response; `deletedCount` is how many records
   * were deleted (0 is not an error). Works for a suspended app too. Also
   * withdraws ready progress exports that may hold the viewer. A player page
   * still open with a valid token can record the viewer again until that
   * token expires.
   *
   * Retried on a network error or 5xx under one Idempotency-Key. If the first
   * attempt's response was lost, the retry is answered with a
   * `ConflictError` (an `already_exists` replay) although the deletion
   * happened; calling again returns `deletedCount: 0`.
   */
  deleteViewerData(
    req: PartialMessage<DeleteViewerDataRequest>,
    opts?: CallOptions,
  ): Promise<DeleteViewerDataResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.deleteViewerData,
      new DeleteViewerDataRequest(req),
      opts,
    );
  }

  /**
   * A progress roll-up across the videos carrying a tag (a course), or an
   * explicit list of up to 200 `videoIds`: viewers and completions per video,
   * the mean share played, and how many viewers completed every video.
   * Exactly one of `tag` and `videoIds` is required. Progress counts what was
   * played; it does not measure attention.
   */
  async summarizeViewerProgress(
    req: PartialMessage<SummarizeViewerProgressRequest>,
    opts?: CallOptions,
  ): Promise<ViewerProgressSummary> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.summarizeViewerProgress,
      new SummarizeViewerProgressRequest(req),
      opts,
    );
    return res.summary!;
  }

  /**
   * Start a CSV export of the progress records of one video (`videoId`) or of
   * the videos carrying a tag (`tag`). Returns the export in `pending`; poll
   * {@link Videos.getProgressExport} until it is `ready`, then download
   * `downloadUrl`. At most 5 exports per app per hour; a sixth is refused
   * with resource_exhausted (code `progress_export_rate_limited`).
   */
  async createProgressExport(
    req: PartialMessage<CreateProgressExportRequest>,
    opts?: CallOptions,
  ): Promise<ProgressExport> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.createProgressExport,
      new CreateProgressExportRequest(req),
      opts,
    );
    return res.export!;
  }

  /**
   * One progress export (`pex_…`). While it is ready it carries
   * `downloadUrl`, valid for one hour and made fresh on every call; treat it
   * like a password. Refused with not_found (code `progress_export_not_found`)
   * for an unknown id.
   */
  async getProgressExport(id: string, opts?: CallOptions): Promise<ProgressExport> {
    const res = await this.transport.unary(
      VideoService,
      VideoService.methods.getProgressExport,
      new GetProgressExportRequest({ id }),
      opts,
    );
    return res.export!;
  }

  /**
   * A short-lived download link for a hosted video's ORIGINAL source file,
   * exactly as it was uploaded or ingested, while Transcodely still stores it
   * (the app's `delete_source_after_days` window after the video is ready, or
   * for as long as the video is pinned). Returns the full response:
   * `downloadUrl`, `expiresAt` (one hour by default), and `sizeBytes` /
   * `contentType` when known.
   *
   * The link is a bearer link: anyone holding it can download the file until
   * `expiresAt`, so do not log or share it. A new link is made on every call,
   * and the download itself is not billed. Rejects with `PreconditionError`
   * when there is no stored source (deleted by retention, a video whose source
   * lived in your own storage, or an upload that has not completed), and with
   * `NotFoundError` for a video of another app.
   */
  getSourceDownloadUrl(
    videoId: string,
    opts?: CallOptions,
  ): Promise<GetSourceDownloadUrlResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getSourceDownloadUrl,
      new GetSourceDownloadUrlRequest({ videoId }),
      opts,
    );
  }

  /**
   * Daily playback totals for an app (plays, approximate watch time and
   * unique viewers per UTC day) over a window of at most 90 days, defaulting
   * to the 30 days ending today. Every day of the window has a row, oldest
   * first, including days with no playback, so the series can be charted as
   * is. The same rollup as {@link Videos.getStats} and
   * {@link Videos.listTopVideos}, lagging real time by up to an hour. Returns
   * the full response (`daily`, `totals`, and the `startDate` / `endDate`
   * actually used).
   */
  getPlaybackSeries(
    req: PartialMessage<GetPlaybackSeriesRequest> = {},
    opts?: CallOptions,
  ): Promise<GetPlaybackSeriesResponse> {
    return this.transport.unary(
      VideoService,
      VideoService.methods.getPlaybackSeries,
      new GetPlaybackSeriesRequest(req),
      opts,
    );
  }
}
