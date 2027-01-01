/**
 * @transcodely/sdk — Official TypeScript SDK for the Transcodely video
 * transcoding API.
 *
 * @example
 * ```ts
 * import { Transcodely, OutputFormat, VideoCodec, Resolution } from "@transcodely/sdk";
 * const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });
 * const job = await client.jobs.create({
 *   inputUrl: "s3://my-bucket/source.mp4",
 *   outputs: [{
 *     type: OutputFormat.HLS,
 *     video: [{ codec: VideoCodec.H264, resolution: Resolution.RESOLUTION_1080P }],
 *   }],
 * });
 * ```
 */

export { Transcodely, type TranscodelyConfig } from "./client.js";

export {
  APIConnectionError,
  APIError,
  AuthenticationError,
  ConflictError,
  type FieldViolation,
  IdempotentReplayError,
  InvalidRequestError,
  JobFailedError,
  NotFoundError,
  PermissionError,
  PreconditionError,
  RateLimitError,
  TranscodelyError,
  UploadAbortedError,
  UploadAlreadyCreatedError,
  UploadError,
  VideoFailedError,
  WaitTimeoutError,
  WebhookError,
  WebhookPayloadError,
  WebhookSignatureError,
  WebhookTimestampError,
} from "./errors.js";

export type { CallOptions, LogEvent, ResponseInfo } from "./transport/transport.js";
export type { WaitOptions } from "./resources/wait.js";

export { Page } from "./pagination.js";

/** Render any generated message as wire-format JSON (snake_case, lowercase enums). */
export { toWireJson } from "./codec/json.js";

// Uploads — the byte-pushing helper behind `client.uploads.putFile(...)`.
export {
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_RETRIES,
  DEFAULT_PART_SIZE,
  DEFAULT_RETRY_BASE_DELAY_MS,
  MAX_PARTS,
  MAX_UPLOAD_SIZE_BYTES,
  MIN_PART_SIZE,
  calculatePartSize,
  calculateTotalParts,
  contentTypeForFilename,
  type PutFileOptions,
  type UploadProgress,
  type UploadSource,
} from "./upload.js";
export { Uploads } from "./resources/uploads.js";

export { API_VERSION, SDK_VERSION, DEFAULT_BASE_URL } from "./version.js";

// ----------------------------------------------------------------------------
// Generated message types and enums.
//
// Every public proto type is re-exported here so callers stay in
// `transcodely` and never have to deep-import generated paths.
// ----------------------------------------------------------------------------

// Pagination + envelope.
export {
  type PaginationRequest,
  type PaginationResponse,
  type ErrorDetails,
  // Codec / format / quality enums shared across messages.
  VideoCodec,
  AudioCodec,
  Container,
  Resolution,
  QualityTier,
  OutputFormat,
  ContentType,
  DeliveryFormat,
  BitrateMode,
} from "./gen/transcodely/v1/common_pb.js";

// Jobs.
export {
  type Job,
  type JobOutput,
  type OutputVariantResult,
  type OutputSpec,
  type VideoVariant,
  type AudioTrackConfig,
  type HLSConfig,
  type DASHConfig,
  type SegmentConfig,
  type ClipConfig,
  type ExecutionTiming,
  type InputTransfer,
  type OutputReport,
  type OutputReportVideo,
  type OutputReportColor,
  type OutputReportAudio,
  type OutputReportVerdict,
  type OutputReportMismatch,
  type OutputReportContentAware,
  type OutputReportContentAwareProbe,
  type PricingSnapshot,
  type VariantPricingSnapshot,
  type JobFee,
  type JobCostBreakdown,
  type JobCostLine,
  type CreateJobRequest,
  type CreateJobResponse,
  type GetJobRequest,
  type GetJobResponse,
  type ListJobsRequest,
  type ListJobsResponse,
  type CancelJobRequest,
  type CancelJobResponse,
  type ConfirmJobRequest,
  type ConfirmJobResponse,
  type WatchJobRequest,
  type WatchJobResponse,
  // One-file output download link: jobs.getOutputDownloadUrl.
  type GetOutputDownloadUrlRequest,
  type GetOutputDownloadUrlResponse,
  JobStatus,
  JobPriority,
  JobCostLineType,
  OutputStatus,
  WatchEventType,
} from "./gen/transcodely/v1/job_pb.js";

// Videos.
export {
  type Video,
  type VideoRendition,
  type VideoTextTrack,
  // One line of Video.costBreakdown: how much of Video.totalCost one kind of
  // charge accounts for. Show an unrecognized kind as a generic line.
  type VideoCostLine,
  type CreateUploadRequest,
  type CreateUploadResponse,
  type CompleteUploadRequest,
  type CompleteUploadResponse,
  type CreateFromUrlRequest,
  type CreateFromUrlResponse,
  type UploadPart,
  type CompletedPart,
  type UploadedPart,
  type CreateMultipartUploadRequest,
  type CreateMultipartUploadResponse,
  type GetUploadPartUrlsRequest,
  type GetUploadPartUrlsResponse,
  type GetMultipartUploadRequest,
  type GetMultipartUploadResponse,
  type CompleteMultipartUploadRequest,
  type CompleteMultipartUploadResponse,
  type AbortMultipartUploadRequest,
  type GetVideoRequest,
  type GetVideoResponse,
  type ListVideosRequest,
  type ListVideosResponse,
  // Sort order for videos.list (`orderBy`); unset means newest first.
  VideoListOrder,
  type UpdateVideoRequest,
  type UpdateVideoResponse,
  type DeleteVideoRequest,
  type WatchVideoRequest,
  type WatchVideoResponse,
  type GetUsageRequest,
  type GetUsageResponse,
  type UsageSummary,
  type DailyUsage,
  type RegionEgressUsage,
  type RegionEgressBytes,
  type GetStatsRequest,
  type GetStatsResponse,
  type VideoStatsDay,
  type VideoStatsTotals,
  type ListTopVideosRequest,
  type ListTopVideosResponse,
  type TopVideo,
  // App-wide daily playback totals: videos.getPlaybackSeries.
  type GetPlaybackSeriesRequest,
  type GetPlaybackSeriesResponse,
  // Original-source download link: videos.getSourceDownloadUrl.
  type GetSourceDownloadUrlRequest,
  type GetSourceDownloadUrlResponse,
  type GetSeoMarkupRequest,
  type GetSeoMarkupResponse,
  type GenerateInsightsRequest,
  type GenerateInsightsResponse,
  // Highlight clips: videos.generateHighlights, or `highlights` on the create
  // requests; listed on Video.highlights (status pending -> ready | failed).
  type HighlightsConfig,
  type VideoHighlight,
  type GenerateHighlightsRequest,
  type GenerateHighlightsResponse,
  VideoHighlightStatus,
  // Caption translation: videos.translateCaptions on a hosted video's
  // existing AI captions, or `autoTranslations` on the create requests.
  type TranslateCaptionsRequest,
  type TranslateCaptionsResponse,
  type TranslationInFlight,
  // Caption restyling: videos.restyleCaptions re-cuts existing AI captions
  // into a new CueStyle without transcribing again.
  type RestyleCaptionsRequest,
  type RestyleCaptionsResponse,
  // Caption style variants: a language can carry its AI captions in several
  // styles (VideoTextTrack.styleVariant, isDefault). videos.setDefaultCaptionStyle
  // changes which one players select; videos.deleteCaptionStyle removes one.
  type SetDefaultCaptionStyleRequest,
  type SetDefaultCaptionStyleResponse,
  type DeleteCaptionStyleRequest,
  type DeleteCaptionStyleResponse,
  // Guide page: Video.guidePage is the video's own setting (DEFAULT follows
  // the app's HostingConfig.guidePagesEnabled; ON / OFF pin it),
  // Video.guidePageEnabled the effective value (absent in video.* webhook
  // payloads) and Video.guideUrl the page when it would render.
  // Free captions trial: videos.getFreeTrial reports whether the organization's
  // one free video is available; pass FreeTrialOptions as `freeTrial` on the
  // upload / URL-ingest requests, and Video.freeTrial (VideoFreeTrial) reports
  // how a video used it.
  type FreeTrial,
  type FreeTrialOptions,
  type VideoFreeTrial,
  type GetFreeTrialRequest,
  type GetFreeTrialResponse,
  // Uploaded caption files: videos.createTextTrack / completeTextTrackUpload /
  // deleteTextTrack. The requests live in video_text_track.proto (below).
  type CreateTextTrackResponse,
  type CompleteTextTrackUploadResponse,
  type DeleteTextTrackResponse,
  // Video.truncation: present when a hosted video was processed only up to
  // the free tier's length limit (source vs encoded duration and the reason).
  type VideoTruncation,
  VideoTruncationReason,
  FreeTrialStatus,
  FreeTrialUnavailableReason,
  GuidePageSetting,
  // What happens when an upload completes (`processing` on the upload
  // requests): AUTO encodes for playback, NONE stores the file and the video
  // settles in status "uploaded".
  UploadProcessing,
  VideoStatus,
  VideoVisibility,
} from "./gen/transcodely/v1/video_pb.js";

// Uploaded caption files (VideoTextTrack.status, uploaded, failureMessage).
export {
  type TextTrackSource,
  type TextTrackUploadSource,
  type CreateTextTrackRequest,
  type CompleteTextTrackUploadRequest,
  type DeleteTextTrackRequest,
  VideoTextTrackStatus,
} from "./gen/transcodely/v1/video_text_track_pb.js";

// Protected playback: client.playbackSigningKeys, videos.createPlaybackToken,
// and signPlaybackToken (below) to sign a token locally. A signing key's
// secret is shown once, at create or rotate.
export {
  type PlaybackSigningKey,
  type CreatePlaybackSigningKeyRequest,
  type CreatePlaybackSigningKeyResponse,
  type ListPlaybackSigningKeysRequest,
  type ListPlaybackSigningKeysResponse,
  type RotatePlaybackSigningKeyRequest,
  type RotatePlaybackSigningKeyResponse,
  type DeletePlaybackSigningKeyRequest,
  type DeletePlaybackSigningKeyResponse,
  type CreatePlaybackTokenRequest,
  type CreatePlaybackTokenResponse,
} from "./gen/transcodely/v1/playback_pb.js";

export {
  signPlaybackToken,
  PLAYBACK_TOKEN_PREFIX,
  PLAYBACK_MAX_RESOLUTIONS,
  DEFAULT_PLAYBACK_TOKEN_EXPIRES_IN,
  MIN_PLAYBACK_TOKEN_EXPIRES_IN,
  MAX_PLAYBACK_TOKEN_EXPIRES_IN,
  type SignPlaybackTokenParams,
  type PlaybackMaxResolution,
} from "./playback/sign.js";

// Viewer progress: how much of a video one viewer played in the hosted player
// (videos.getViewerProgress / listViewerProgress / deleteViewerData), plus the
// course roll-up and CSV export (summarizeViewerProgress, create/getProgressExport).
export {
  type ViewerProgress,
  type GetViewerProgressRequest,
  type GetViewerProgressResponse,
  type ListViewerProgressRequest,
  type ListViewerProgressResponse,
  type DeleteViewerDataRequest,
  type DeleteViewerDataResponse,
} from "./gen/transcodely/v1/viewer_progress_pb.js";

export {
  type SummarizeViewerProgressRequest,
  type SummarizeViewerProgressResponse,
  type ViewerProgressSummary,
  type VideoProgressSummary,
  type ProgressExport,
  type CreateProgressExportRequest,
  type CreateProgressExportResponse,
  type GetProgressExportRequest,
  type GetProgressExportResponse,
  ProgressExportStatus,
} from "./gen/transcodely/v1/viewer_progress_report_pb.js";

// Presets.
export {
  type Preset,
  type PresetVariant,
  type VideoSettings,
  type AudioSettings,
  type CreatePresetRequest,
  type CreatePresetResponse,
  type GetPresetRequest,
  type GetPresetResponse,
  type GetPresetBySlugRequest,
  type GetPresetBySlugResponse,
  type ListPresetsRequest,
  type ListPresetsResponse,
  type UpdatePresetRequest,
  type UpdatePresetResponse,
  type DuplicatePresetRequest,
  type DuplicatePresetResponse,
  type ArchivePresetRequest,
} from "./gen/transcodely/v1/preset_pb.js";

// Origins.
export {
  type Origin,
  type OriginRef,
  type GcsCredentials,
  type S3Credentials,
  type HttpCredentials,
  type GcsOriginConfig,
  type S3OriginConfig,
  type HttpOriginConfig,
  type R2OriginConfig,
  type ValidationResult,
  type CreateOriginRequest,
  type CreateOriginResponse,
  type GetOriginRequest,
  type GetOriginResponse,
  type ListOriginsRequest,
  type ListOriginsResponse,
  type UpdateOriginRequest,
  type UpdateOriginResponse,
  type ValidateOriginRequest,
  type ValidateOriginResponse,
  type ArchiveOriginRequest,
  OriginProvider,
  OriginPermission,
  OriginStatus,
  R2Jurisdiction,
} from "./gen/transcodely/v1/origin_pb.js";

// Ingest rules.
export {
  type IngestRule,
  type IngestRuleFilters,
  type IngestRuleAction,
  type StorageEvent,
  type CreateIngestRuleRequest,
  type CreateIngestRuleResponse,
  type GetIngestRuleRequest,
  type GetIngestRuleResponse,
  type ListIngestRulesRequest,
  type ListIngestRulesResponse,
  type UpdateIngestRuleRequest,
  type UpdateIngestRuleResponse,
  type DeleteIngestRuleRequest,
  type DeleteIngestRuleResponse,
  type ListIngestEventsRequest,
  type ListIngestEventsResponse,
  type TestIngestRuleRequest,
  type TestIngestRuleResponse,
  type ReplayIngestEventRequest,
  type ReplayIngestEventResponse,
  StorageEventSource,
  StorageEventStatus,
} from "./gen/transcodely/v1/ingest_rule_pb.js";

// Bulk imports: client.imports.
export {
  type ImportSource,
  type ImportDefaults,
  type ImportTextTrackInput,
  type ImportItemInput,
  type ImportQuote,
  type ImportCounts,
  type Import,
  type ImportItemError,
  type ImportItemWarning,
  type ImportItem,
  type CreateImportRequest,
  type CreateImportResponse,
  type AddImportItemsRequest,
  type AddImportItemsResponse,
  type GetImportRequest,
  type GetImportResponse,
  type ListImportsRequest,
  type ListImportsResponse,
  type StartImportRequest,
  type StartImportResponse,
  type UpdateImportRequest,
  type UpdateImportResponse,
  type PauseImportRequest,
  type PauseImportResponse,
  type ResumeImportRequest,
  type ResumeImportResponse,
  type CancelImportRequest,
  type CancelImportResponse,
  type ListImportItemsRequest,
  type ListImportItemsResponse,
  // Vimeo import (ImportSourceType.VIMEO): not available yet. The API refuses
  // it with parameter_unsupported until it is switched on.
  type VimeoImportSource,
  type ImportSourceFile,
  type ImportSourceAccount,
  type ImportPreview,
  type ImportPreviewFolder,
  type ImportPreviewVideo,
  type ImportPreviewCounts,
  type PreviewImportRequest,
  type PreviewImportResponse,
  type UpdateImportSourceCredentialsRequest,
  type UpdateImportSourceCredentialsResponse,
  type ExportImportMappingRequest,
  type ExportImportMappingResponse,
  ImportStatus,
  ImportPauseReason,
  ImportItemStatus,
  ImportSourceType,
  ImportSourceSkipReason,
  ImportMappingFormat,
} from "./gen/transcodely/v1/import_pb.js";

// Apps.
export {
  type App,
  type HostingConfig,
  type AutoProfileDefaults,
  type CreateAppRequest,
  type CreateAppResponse,
  type GetAppRequest,
  type GetAppResponse,
  // apps.getEffectiveLimits: the job-shape limits in force for an app.
  type AppEffectiveLimits,
  type UpdateAppRequest,
  type UpdateAppResponse,
  type ListAppsRequest,
  type ListAppsResponse,
  type ArchiveAppRequest,
  type EnableHostingRequest,
  type EnableHostingResponse,
  type UpdateHostingConfigRequest,
  type UpdateHostingConfigResponse,
  type PlayerConfig,
  type CaptionStyle,
  type UpdatePlayerConfigRequest,
  type UpdatePlayerConfigResponse,
  type UpdateSpendLimitRequest,
  type UpdateSpendLimitResponse,
  type GetSpendRequest,
  type GetSpendResponse,
  type GetPricingRequest,
  type GetPricingResponse,
  type PricingEntry,
  AppStatus,
} from "./gen/transcodely/v1/app_pb.js";

// Billing. Read through `client.billing`, which needs a dashboard session token
// for an organization owner plus `organizationId` — an API key is scoped to one
// app, while an invoice settles a whole organization, so API keys are rejected.
//
// Monetary amounts are integer minor units (cents) of the invoice currency, and
// following the protobuf JSON mapping for 64-bit integers they arrive as
// strings ("1250" is EUR 12.50).
export {
  type Invoice,
  type InvoiceLineItem,
  type ListInvoicesRequest,
  type ListInvoicesResponse,
  type GetInvoiceRequest,
  type GetInvoiceResponse,
  type GetUpcomingInvoiceRequest,
  type GetUpcomingInvoiceResponse,
  InvoiceStatus,
  InvoiceLineType,
} from "./gen/transcodely/v1/billing_pb.js";

// Payment methods. `BillingProfile` reports whether the payment provider holds
// a chargeable method; a portal session is the only place a card is added or
// replaced, so card details never reach this SDK.
//
// Branch on `PaymentMethodState`, not on the card fields: `brand` and `last4`
// are frequently absent even for a working card, since the provider does not
// always expose card metadata.
export {
  type BillingProfile,
  type BillingPaymentMethod,
  type BillingPortalSession,
  // billing.createBillingSession returns a checkout instead of a portal
  // session while the organization's billing setup is incomplete.
  type BillingCheckoutSession,
  type GetBillingProfileRequest,
  type GetBillingProfileResponse,
  type CreateBillingPortalSessionRequest,
  type CreateBillingPortalSessionResponse,
  PaymentMethodState,
} from "./gen/transcodely/v1/billing_pb.js";

// Budgets. A budget only ever NOTIFIES: crossing 100% sends an email and
// changes nothing else — no job is rejected. The hard cap is the per-app spend
// limit (`client.apps.setSpendLimit`), which refuses new jobs at 100%. An
// organization can use either, both, or neither.
//
// `amountEur` and `usedPercent` are absent when no budget is set; `spentEur` is
// populated either way. Amounts here are EUR as doubles, not cents.
export {
  type Budget,
  type GetBudgetRequest,
  type GetBudgetResponse,
  type UpdateBudgetRequest,
  type UpdateBudgetResponse,
} from "./gen/transcodely/v1/billing_pb.js";

// Outstanding balance — usage accrued but not yet captured onto a statement,
// and the number that decides whether new jobs are admitted. Not the same as
// the upcoming invoice (this period's accrual) or a budget (which never stops
// counting when an invoice is issued).
//
// Reminder emails at 80/100/125/150/175% restrict NOTHING; only `hardStopCents`
// — twice `thresholdCents` — refuses new jobs, with error code
// `outstanding_balance_exceeded`. Branch on `blocked`, and gate any "pay now"
// action on `settlementAvailable`.
//
// Amounts are integer minor units (cents) and arrive as strings per the
// protobuf 64-bit integer JSON mapping ("1250" is EUR 12.50).
export {
  type OutstandingBalance,
  type Settlement,
  type GetOutstandingBalanceRequest,
  type GetOutstandingBalanceResponse,
  type SettleOutstandingBalanceRequest,
  type SettleOutstandingBalanceResponse,
  TrustTier,
  ExposureThresholdSource,
} from "./gen/transcodely/v1/billing_pb.js";

// Billing standing — `BillingProfile.standing`, derived from the organization's
// billing facts rather than assigned, so there is nothing to set. `FREE` and
// `DELINQUENT` both resolve usage limits to the free tier's, but `DELINQUENT`
// still bills; neither is a suspension. An organization exempt from the
// payment-method requirement always reports `ACTIVE`.
export { BillingStanding } from "./gen/transcodely/v1/common_pb.js";

// Billing treatment and dunning stage — admin vocabulary, exported so the
// generated types they annotate can be named, not because a customer-facing
// call returns them.
//
// `BillingTreatment` types `Organization.billingTreatment`, which the API
// populates for admin readers only; it is a commercial DECISION (may automation
// act on this account) and is orthogonal to `BillingStanding`, which is a
// derived FACT about payment health. `DunningStage` is how far the consequences
// of an unpaid statement have progressed and rides on admin surfaces only —
// no field reachable from this SDK carries it today.
export {
  BillingTreatment,
  DunningStage,
} from "./gen/transcodely/v1/common_pb.js";

// Webhooks. The proto-level `Event` is re-exported as `APIEvent` to keep
// the customer-facing discriminated union `WebhookEvent` (in ./webhooks)
// as the primary `Event` type developers reach for.
export {
  type Event as APIEvent,
  type WebhookEndpoint,
  type WebhookDelivery,
  type CreateWebhookEndpointRequest,
  type CreateWebhookEndpointResponse,
  type RetrieveWebhookEndpointRequest,
  type RetrieveWebhookEndpointResponse,
  type UpdateWebhookEndpointRequest,
  type UpdateWebhookEndpointResponse,
  type DeleteWebhookEndpointRequest,
  type DeleteWebhookEndpointResponse,
  type ListWebhookEndpointsRequest,
  type ListWebhookEndpointsResponse,
  type RotateWebhookSecretRequest,
  type RotateWebhookSecretResponse,
  type ListEventsRequest,
  type ListEventsResponse,
  type RetrieveEventRequest,
  type RetrieveEventResponse,
  type ResendEventRequest,
  type ResendEventResponse,
  type ListWebhookDeliveriesRequest,
  type ListWebhookDeliveriesResponse,
  type SendTestWebhookRequest,
  type SendTestWebhookResponse,
  type GetEndpointHealthRequest,
  type GetEndpointHealthResponse,
  type HealthBucket,
  type EndpointHealthSummary,
} from "./gen/transcodely/v1/webhook_pb.js";

export {
  Webhooks,
  constructEvent,
  verifySignature,
  isKnownEvent,
  isEventType,
  DEFAULT_TOLERANCE_SECONDS,
  EVENT_ID_HEADER,
  SIGNATURE_HEADER,
  WEBHOOK_EVENT_TYPES,
  type EventBase,
  type SpendLimitNotification,
  type WebhookEvent,
  type KnownWebhookEvent,
  type UnknownWebhookEvent,
  type WebhookEventType,
  type VerifyOptions,
} from "./webhooks/index.js";

// Health. `client.health.check()` resolves to a HealthCheckResponse whose
// `status` — and each entry of `components` — is a HealthStatus, so both the
// enum and the message types belong on the public surface.
export {
  type HealthCheckRequest,
  type HealthCheckResponse,
  type ComponentHealth,
  HealthStatus,
} from "./gen/transcodely/v1/health_pb.js";

// API keys.
export {
  type APIKey,
  type CreateAPIKeyRequest,
  type CreateAPIKeyResponse,
  type GetAPIKeyRequest,
  type GetAPIKeyResponse,
  type ListAPIKeysRequest,
  type ListAPIKeysResponse,
  type RevokeAPIKeyRequest,
} from "./gen/transcodely/v1/api_key_pb.js";

// Organizations.
export {
  type Organization,
  type CheckSlugRequest,
  type CheckSlugResponse,
  type CreateOrganizationRequest,
  type CreateOrganizationResponse,
  type GetOrganizationRequest,
  type GetOrganizationResponse,
  type UpdateOrganizationRequest,
  type UpdateOrganizationResponse,
  type ListOrganizationsRequest,
  type ListOrganizationsResponse,
  type SignupAttribution,
  OrganizationStatus,
} from "./gen/transcodely/v1/organization_pb.js";

// Memberships.
export {
  type Membership,
  type MembershipWithUser,
  type GetMembershipRequest,
  type GetMembershipResponse,
  type ListMembershipsRequest,
  type ListMembershipsResponse,
  type UpdateMembershipRoleRequest,
  type UpdateMembershipRoleResponse,
  type RemoveMembershipRequest,
  MembershipRole,
  MembershipStatus,
} from "./gen/transcodely/v1/membership_pb.js";

// Users.
export {
  type User,
  type UserWithOrganizations,
  type UserOrganization,
  type GetMeRequest,
  type GetMeResponse,
  type GetUserRequest,
  type GetUserResponse,
  type UpdateMeRequest,
  type UpdateMeResponse,
  type ListUsersRequest,
  type ListUsersResponse,
  UserStatus,
  UserApprovalStatus,
} from "./gen/transcodely/v1/user_pb.js";

// ----------------------------------------------------------------------------
// Feature configuration messages and their enums.
// These ride inside an OutputSpec / PresetVariant on a job creation request.
// ----------------------------------------------------------------------------

export {
  type DRMConfig,
  type BYOKConfig,
  type KeyServerConfig,
  DRMSystem,
  EncryptionScheme,
} from "./gen/transcodely/v1/drm_pb.js";

export {
  type HDRConfig,
  HDRFormat,
  HDRMode,
  ToneMapping,
} from "./gen/transcodely/v1/hdr_pb.js";

// `ContentAwareConfig` tunes one output's encode to its content, billed at 1.5x
// when the analysis shapes the encode. Both modes are accepted at create.
//
// `ContentAwareMode.PER_TITLE`: the worker finds the CRF this source needs to reach the VMAF
// target and encodes the declared ladder at it. The ladder is unchanged, so the
// price quoted at create still holds. It needs at least one video rendition that
// is not pinned to an explicit bitrate (`parameter_incompatible` at create) and
// a source of at least 120 seconds (`per_title_source_too_short`, at probe).
//
// `ContentAwareMode.AUTO_ABR` (hls, dash or adaptive outputs only): declare one seed video
// rendition with no resolution, width, height or bitrate, plus optional bounds in
// `AutoABRConfig`. The API expands the seed into a ceiling of standard rungs
// (480p up to 1080p by default, never above the source), the worker drops the
// rungs the content does not need, and you are billed for the rungs rendered,
// never above the estimate. On a source too short to analyse, the whole ceiling
// renders at the quality tier's static settings and is billed at 1.0x.
//
// Either mode is refused with `parameter_forbidden` on an output that has an
// `HDRMode.TONEMAP` variant, and an auto_abr block sent with per_title is
// refused the same way. What the analysis decided comes back on
// `report.contentAware`.
export {
  type ContentAwareConfig,
  type AutoABRConfig,
  type ContentAnalysis,
  ContentAwareMode,
} from "./gen/transcodely/v1/content_aware_pb.js";

export {
  type SubtitleTrack,
  type SubtitleResult,
  type BurnInStyle,
  // How AI captions are cut into cues: a preset and/or explicit limits. Set
  // on a generate SubtitleTrack, the inline-captions create requests, or as
  // the app default (App.cueStyle); resolved on VideoTextTrack.cueStyle.
  type CueStyle,
  CueStylePreset,
  SubtitleOperation,
  SubtitleFormat,
} from "./gen/transcodely/v1/subtitles_pb.js";

// ChapterPoint / ChapterResult carry the opt-in auto-chapters pass over
// generated captions (SubtitleTrack.generateChapters). Not yet populated:
// auto-chapters is rolling out together with the `generate` subtitle
// operation. Exported ahead of the rollout so consumers can code against the
// shape now.
export {
  type ChapterPoint,
  type ChapterResult,
} from "./gen/transcodely/v1/subtitles_pb.js";

// Transcripts and insights. Every `generate` subtitle track writes transcript
// renditions (json, txt, md) reported as TranscriptRendition on
// SubtitleResult.transcriptRenditions and VideoTextTrack.transcriptRenditions.
// The opt-in insights pass (InsightsOptions on the track) is reported as
// TranscriptInsights on Job.insights and Video.insights. videos.generateInsights
// runs the same pass over a hosted video's existing captions (source "video").
export {
  type TranscriptOptions,
  type InsightsOptions,
  type TranscriptRendition,
  type TranscriptInsights,
  type InsightsQuestion,
  type InsightsTerm,
  type InsightsHighlight,
  TranscriptStyle,
  TranscriptFormat,
  InsightsStatus,
  InsightsSource,
} from "./gen/transcodely/v1/subtitles_pb.js";

export {
  type WatermarkConfig,
  type WatermarkPixelPlacement,
  WatermarkAnchor,
} from "./gen/transcodely/v1/watermark_pb.js";

export {
  type ThumbnailSpec,
  type ThumbnailResult,
  ThumbnailMode,
  ThumbnailFormat,
} from "./gen/transcodely/v1/thumbnails_pb.js";

export {
  type StreamingConfig,
  HLSSegmentFormat,
  HLSPlaylistType,
  GOPAlignmentMode,
} from "./gen/transcodely/v1/streaming_pb.js";

export {
  type InputMetadata,
  type VideoStreamInfo,
  type AudioStreamInfo,
  type SubtitleStreamInfo,
} from "./gen/transcodely/v1/media_pb.js";

// Codec-specific encoder options. Pass these via OutputSpec.video[].h264 / .h265 / .vp9 / .av1.
export { type H264Options } from "./gen/transcodely/v1/codec_h264_pb.js";
export { type H265Options } from "./gen/transcodely/v1/codec_h265_pb.js";
export { type VP9Options } from "./gen/transcodely/v1/codec_vp9_pb.js";
export { type AV1Options } from "./gen/transcodely/v1/codec_av1_pb.js";
