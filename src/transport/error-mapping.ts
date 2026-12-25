/**
 * Map a Connect-RPC error response (HTTP status + JSON body) to one of our
 * typed `TranscodelyError` subclasses.
 *
 * The Transcodely API returns Connect-style error bodies:
 * ```json
 * {
 *   "code": "invalid_argument",
 *   "message": "human-readable explanation",
 *   "details": [{
 *     "type": "transcodely.v1.ErrorDetails",
 *     "value": "...",
 *     "debug": {
 *       "code": "validation_error",
 *       "message": "...",
 *       "fieldViolations": [{
 *         "field": "outputs[0].video[0].crf",
 *         "description": "[parameter_out_of_range] ..."
 *       }]
 *     }
 *   }]
 * }
 * ```
 */

import {
  APIConnectionError,
  APIError,
  AuthenticationError,
  ConflictError,
  IdempotentReplayError,
  InvalidRequestError,
  NotFoundError,
  PermissionError,
  PreconditionError,
  RateLimitError,
  type FieldViolation,
  type TranscodelyError,
} from "../errors.js";

interface ConnectErrorBody {
  code?: string;
  message?: string;
  details?: Array<{
    type?: string;
    value?: string;
    debug?: {
      code?: string;
      message?: string;
      field_violations?: FieldViolation[];
      fieldViolations?: FieldViolation[];
    };
  }>;
}

interface MapArgs {
  status: number;
  body: unknown;
  headers: Headers;
}

export function mapHttpError({ status, body, headers }: MapArgs): TranscodelyError {
  const requestId = headers.get("x-request-id") ?? undefined;
  const parsed = parseBody(body);
  const message = parsed.message ?? `HTTP ${status}`;
  const detail = parsed.details?.find(isErrorDetails)?.debug;
  // The ErrorDetails code when the body carries one; otherwise the `error-code`
  // discriminator the API stamps on every error, which a unary call receives
  // as a response header. Many refusals (a spend cap among them) carry only
  // the header.
  const code = detail?.code || headers.get("error-code") || undefined;
  const violations = detail?.field_violations ?? detail?.fieldViolations ?? [];
  const opts = {
    message,
    code,
    type: parsed.code,
    errors: violations,
    httpStatus: status,
    requestId,
    raw: body,
  };

  // Precondition failures are classified on the Connect code in the body: the
  // API's connect-go transport sends failed_precondition as HTTP 400, not 412.
  // 412 stays as a fallback for bodies that carry no Connect code.
  if (parsed.code === "failed_precondition") return new PreconditionError(opts);
  if (status === 401) return new AuthenticationError(opts);
  if (status === 403) return new PermissionError(opts);
  if (status === 404) return new NotFoundError(opts);
  if (status === 409) {
    const replay = headers.get("idempotent-replay");
    if (replay && replay !== "in-flight") {
      return new IdempotentReplayError({ ...opts, resourceIds: resourceIds(headers) });
    }
    return new ConflictError(opts);
  }
  if (status === 412) return new PreconditionError(opts);
  if (status === 422) return new InvalidRequestError(opts);
  if (status === 429) {
    const retry = headers.get("retry-after");
    const retryAfterMs = retry ? Math.max(0, parseInt(retry, 10) * 1000) : undefined;
    return new RateLimitError({ ...opts, retryAfterMs });
  }
  if (status >= 500) return new APIError(opts);
  if (status >= 400) return new InvalidRequestError(opts);
  return new APIError(opts);
}

/** The HTTP status the API answers each Connect code with on an ordinary call. */
const CONNECT_STATUS: Record<string, number> = {
  canceled: 499,
  unknown: 500,
  deadline_exceeded: 504,
  not_found: 404,
  already_exists: 409,
  permission_denied: 403,
  resource_exhausted: 429,
  aborted: 409,
  unimplemented: 501,
  internal: 500,
  unavailable: 503,
  data_loss: 500,
  unauthenticated: 401,
};

/**
 * Map an error found inside a stream. The HTTP status of a stream is 200
 * whatever happens in it: the error comes in the end-of-stream frame, with the
 * metadata an ordinary call gets as response headers beside it. Both are put
 * back where {@link mapHttpError} looks, so the same refusal is the same error
 * class either way.
 */
export function mapStreamError(
  error: { code?: string },
  metadata: Record<string, string[]> | undefined,
  responseHeaders: Headers,
): TranscodelyError {
  const headers = new Headers(responseHeaders);
  for (const [name, values] of Object.entries(metadata ?? {})) {
    try {
      headers.set(name, [values].flat().join(", "));
    } catch {
      /* not a legal header: nothing here reads it */
    }
  }
  return mapHttpError({ status: CONNECT_STATUS[error.code ?? ""] ?? 400, body: error, headers });
}

export function connectionError(cause: unknown, message?: string): APIConnectionError {
  const msg =
    message ?? (cause instanceof Error ? cause.message : "network request failed");
  return new APIConnectionError({ message: msg, cause });
}

/**
 * The created resources' ids an `already_exists` replay names, as Connect error
 * metadata (`video-id`, `upload-id`, …), which a unary call receives as
 * response headers. Keys are camelCased like every wire field in this SDK
 * (`video-id` → `videoId`, `upload-id` → `uploadId`). Infrastructure headers
 * that also end in `-id` are skipped: anything `x-`, `cf-` or `fly-`
 * prefixed, and `…request-id`, `…trace-id`, `…ray-id`. A value is kept when
 * it is 1 to 256 printable, non-space ASCII characters (multipart upload ids
 * from S3-compatible stores carry `~`, `+`, `/`, `=`).
 */
function resourceIds(headers: Headers): Record<string, string> {
  const ids: Record<string, string> = {};
  headers.forEach((value, name) => {
    if (
      /^[a-z0-9]+(-[a-z0-9]+)*-id$/.test(name) &&
      !/^(x|cf|fly)-/.test(name) &&
      !/(request|trace|ray)-id$/.test(name) &&
      /^[\x21-\x7e]{1,256}$/.test(value)
    ) {
      ids[name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = value;
    }
  });
  return ids;
}

const ERROR_DETAILS_TYPE = "transcodely.v1.ErrorDetails";

// A detail is read as ErrorDetails when it says so. One with no type is read
// too, for bodies that omit it; a detail of any other type is skipped, so the
// error degrades to its message instead of taking a foreign detail's fields.
function isErrorDetails(d: { type?: string }): boolean {
  return (
    d.type === undefined ||
    d.type === ERROR_DETAILS_TYPE ||
    d.type.endsWith(`/${ERROR_DETAILS_TYPE}`)
  );
}

function parseBody(body: unknown): ConnectErrorBody {
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as ConnectErrorBody;
    } catch {
      return { message: body };
    }
  }
  if (typeof body === "object" && body !== null) return body as ConnectErrorBody;
  return {};
}
