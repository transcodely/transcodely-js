/**
 * Error hierarchy for the Transcodely SDK. All errors thrown by SDK methods
 * inherit from {@link TranscodelyError}, so a single `catch` block plus
 * `instanceof` checks is enough for typed handling.
 *
 * @example
 * ```ts
 * try {
 *   await client.jobs.create(params);
 * } catch (err) {
 *   if (err instanceof InvalidRequestError) {
 *     for (const violation of err.errors) {
 *       console.warn(`${violation.field}: ${violation.description}`);
 *     }
 *   } else if (err instanceof RateLimitError) {
 *     await sleep(err.retryAfterMs ?? 1000);
 *   } else {
 *     throw err;
 *   }
 * }
 * ```
 */

import type { Job } from "./gen/transcodely/v1/job_pb.js";
import type { Video } from "./gen/transcodely/v1/video_pb.js";

export interface FieldViolation {
  field: string;
  description: string;
}

export interface ErrorPayload {
  /** Connect error code, e.g. "invalid_argument". */
  type?: string;
  /** Server-side machine-readable code, e.g. "validation_error". */
  code?: string;
  /** Human-readable explanation. */
  message?: string;
  /** Field-level validation errors (for InvalidRequestError). */
  errors?: FieldViolation[];
}

export interface TranscodelyErrorOptions {
  message: string;
  code?: string;
  type?: string;
  errors?: FieldViolation[];
  httpStatus?: number;
  requestId?: string;
  raw?: unknown;
  cause?: unknown;
}

/** Base class for every error the SDK throws. */
export class TranscodelyError extends Error {
  /** Server-side error code (e.g. "validation_error"). */
  readonly code: string | undefined;
  /** Connect error code (e.g. "invalid_argument"). */
  readonly type: string | undefined;
  /** Field-level validation violations. */
  readonly errors: FieldViolation[];
  /** HTTP status code, if any. */
  readonly httpStatus: number | undefined;
  /** `req_*` ID returned by the server in `X-Request-Id`, if any. */
  readonly requestId: string | undefined;
  /** Raw response body or original error object. */
  readonly raw: unknown;

  constructor(opts: TranscodelyErrorOptions) {
    super(opts.message, opts.cause ? { cause: opts.cause } : undefined);
    this.name = new.target.name;
    this.code = opts.code;
    this.type = opts.type;
    this.errors = opts.errors ?? [];
    this.httpStatus = opts.httpStatus;
    this.requestId = opts.requestId;
    this.raw = opts.raw;
  }
}

/** Network failure: DNS, TLS, connection refused, no HTTP response. */
export class APIConnectionError extends TranscodelyError {}

/** Server-side internal error (5xx). */
export class APIError extends TranscodelyError {}

/** 401 — invalid, missing, revoked, or expired API key. */
export class AuthenticationError extends TranscodelyError {}

/** 403 — authenticated but lacking permission for the requested resource. */
export class PermissionError extends TranscodelyError {}

/** 404 — entity not found. */
export class NotFoundError extends TranscodelyError {}

/** 409 — already exists, idempotency conflict, slug taken. */
export class ConflictError extends TranscodelyError {}

/**
 * 409 `already_exists` for a retried write whose first attempt already
 * succeeded, when the API did not keep that first response to replay (it held
 * a secret, a signed URL or another bearer link). The write is not run again;
 * {@link resourceIds} names what the first attempt created, so it can be
 * fetched instead of orphaned.
 *
 * Keys are camelCased like every wire field in this SDK: the API's metadata
 * `video-id` and `upload-id` are `videoId` and `uploadId` here (the Python
 * SDK's `video_id` / `upload_id`). Empty when the API sent none, and always
 * empty in a browser calling the API directly, which cannot read those
 * response headers (an API older than 5.53.1 sends no replay marker at
 * all, and answers with a plain {@link ConflictError}).
 */
export class IdempotentReplayError extends ConflictError {
  readonly resourceIds: Readonly<Record<string, string>>;
  constructor(opts: TranscodelyErrorOptions & { resourceIds?: Record<string, string> }) {
    super(opts);
    this.resourceIds = Object.freeze({ ...(opts.resourceIds ?? {}) });
  }
}

/**
 * 429 — rate-limited, or refused by a quota. {@link retryAfterMs} reflects the
 * `Retry-After` header.
 *
 * The SDK retries a rate limit on its own (no `code`, `resource_exhausted`, or
 * a code containing `rate_limit`). A quota refusal — `code` is
 * `limit_exceeded` (the app's spend limit), `queue_limit_exceeded` or
 * `free_trial_unavailable_today` — is thrown on the first answer, since
 * waiting a few seconds does not clear it.
 */
export class RateLimitError extends TranscodelyError {
  readonly retryAfterMs: number | undefined;
  constructor(opts: TranscodelyErrorOptions & { retryAfterMs?: number }) {
    super(opts);
    this.retryAfterMs = opts.retryAfterMs;
  }
}

/** 400 / 422 — request body or parameters were invalid. */
export class InvalidRequestError extends TranscodelyError {}

/**
 * Connect code `failed_precondition` (HTTP 400 on the wire) — the request is
 * valid but the resource or account is in the wrong state, e.g. a job that is
 * not cancelable, or a billing refusal such as `billing_past_due`.
 */
export class PreconditionError extends TranscodelyError {}

/**
 * Raised by `client.uploads.putFile` when the byte transfer itself fails —
 * a presigned PUT rejected after retries, a store that returned no ETag, or a
 * source the SDK refuses to send (empty, over the 5 GB ceiling, a stream with
 * no declared size). Errors from the upload RPCs themselves stay in their own
 * classes; this one covers the part of the upload the API never sees.
 */
export class UploadError extends TranscodelyError {}

/** The upload's `signal` fired. The multipart upload is aborted server-side. */
export class UploadAbortedError extends UploadError {}

/**
 * The call that opens the upload succeeded on the API, but its answer was lost
 * on the way back, and the SDK's retry was answered `already_exists` because
 * that answer (it holds the presigned URLs) is never stored for replay. No
 * bytes were sent. The video exists in `uploading` status: {@link videoId}
 * names it, and {@link uploadId} the multipart upload when there is one, so
 * you can delete the video (`client.videos.delete`) or abort the multipart
 * upload instead of leaving it behind, then call `putFile` again. `cause` is
 * the {@link IdempotentReplayError}.
 */
export class UploadAlreadyCreatedError extends UploadError {
  readonly videoId: string;
  readonly uploadId: string | undefined;
  constructor(opts: TranscodelyErrorOptions & { videoId: string; uploadId?: string }) {
    super(opts);
    this.videoId = opts.videoId;
    this.uploadId = opts.uploadId;
  }
}

/**
 * Thrown by `client.jobs.waitUntilDone` when the job ends `failed`,
 * `canceled` or `partial`. `code` is the job's `errorCode`; {@link job} is the
 * job as last seen, to inspect its outputs.
 */
export class JobFailedError extends TranscodelyError {
  readonly job: Job;
  constructor(opts: TranscodelyErrorOptions & { job: Job }) {
    super(opts);
    this.job = opts.job;
  }
}

/**
 * Thrown by `client.videos.waitUntilReady` when the video ends `error`,
 * `archived` or `deleted` instead of `ready`. The message is the video's
 * `errorMessage` when it has one; {@link video} is the video as last seen.
 */
export class VideoFailedError extends TranscodelyError {
  readonly video: Video;
  constructor(opts: TranscodelyErrorOptions & { video: Video }) {
    super(opts);
    this.video = opts.video;
  }
}

/** A `waitUntil…` helper gave up after its `timeoutMs`. Nothing was canceled. */
export class WaitTimeoutError extends TranscodelyError {}

/**
 * Base class for errors thrown by {@link Webhooks.constructEvent}. Unlike the
 * other SDK errors, these originate locally — the SDK never made a network
 * call when these fire — so `httpStatus` and `requestId` are always
 * undefined.
 */
export class WebhookError extends TranscodelyError {
  constructor(message: string, opts: { cause?: unknown } = {}) {
    super({ message, cause: opts.cause });
  }
}

/** Signature header was missing/malformed or no `v1=` entry matched the computed HMAC. */
export class WebhookSignatureError extends WebhookError {}

/** Signature timestamp is outside the tolerance window (default 300 s). */
export class WebhookTimestampError extends WebhookError {}

/** Body was valid JSON but did not match the expected event envelope shape. */
export class WebhookPayloadError extends WebhookError {}
