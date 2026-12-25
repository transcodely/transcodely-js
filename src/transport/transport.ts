/**
 * Hand-rolled Connect-RPC HTTP transport.
 *
 * Why not @connectrpc/connect-node? Connect-ES doesn't expose a hook for
 * swapping the JSON codec, but Transcodely's wire format requires
 * snake_case + simplified-enum JSON. Owning the transport gives us control
 * end-to-end with ~200 LoC.
 *
 * Wire format reference:
 *   - Unary: POST {baseUrl}/{service.fullName}/{method.name}
 *            Content-Type: application/json
 *            body: JSON-encoded request
 *   - Server-streaming: same URL, Content-Type: application/connect+json
 *            body: length-prefixed enveloped frames
 *            stream ends with an end-stream frame (flag bit 0x02)
 */

import type { Message, MessageType } from "@bufbuild/protobuf";
import { MethodKind } from "@bufbuild/protobuf";

import { APIConnectionError, RateLimitError, TranscodelyError } from "../errors.js";
import { API_VERSION, DEFAULT_BASE_URL } from "../version.js";

import { deserialize, serialize } from "../codec/json.js";
import {
  connectionError,
  mapHttpError,
  mapStreamError,
} from "./error-mapping.js";
import {
  clientUserAgentJson,
  userAgent,
  uuidv4,
} from "./headers.js";

export interface Service {
  typeName: string;
  methods: Record<
    string,
    {
      name: string;
      I: MessageType;
      O: MessageType;
      kind: MethodKind;
    }
  >;
}

export interface TransportConfig {
  apiKey: string;
  /**
   * Organization every request is made against, sent as `X-Organization-ID`.
   *
   * API-key callers never need this — a key is already scoped to one app, and
   * therefore to one organization. It is required for the org-scoped surfaces a
   * dashboard session token reaches, `client.billing` among them, which answer
   * 400 invalid_argument without it.
   */
  organizationId?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  apiVersion?: string;
  defaultHeaders?: Record<string, string>;
  fetchImpl?: typeof fetch;
  /** Logger called on each request lifecycle event (success or error). */
  logger?: (event: LogEvent) => void;
}

export interface LogEvent {
  service: string;
  method: string;
  durationMs: number;
  attempt: number;
  status?: number;
  requestId?: string;
  /** True when the API answered with the stored response of an earlier call with the same Idempotency-Key. */
  idempotentReplayed?: boolean;
  error?: TranscodelyError;
}

/** What the API said about the most recent response, beside its body. */
export interface ResponseInfo {
  /** `req_…` from the `X-Request-Id` header. Treat it as opaque. */
  requestId: string | undefined;
  /** HTTP status of the response. */
  httpStatus: number;
  /**
   * True when the API answered a retried write with the stored response of
   * the first attempt (`Idempotent-Replayed: true`) instead of running it
   * again. Always false for reads, and from APIs that do not replay.
   */
  idempotentReplayed: boolean;
}

export interface CallOptions {
  /**
   * Per-call timeout override (ms); 0 turns it off. For a stream it bounds the
   * wait for the first event only: a watch then lasts as long as the API keeps
   * sending.
   */
  timeoutMs?: number;
  /** Per-call max retries override. */
  maxRetries?: number;
  /** AbortSignal to cancel an in-flight request or stream. */
  signal?: AbortSignal;
  /** Custom Idempotency-Key header (else SDK generates one for non-streaming writes). */
  idempotencyKey?: string;
  /** Per-call API version override. */
  apiVersion?: string;
  /** Extra headers to merge into the request. */
  headers?: Record<string, string>;
}

export class Transport {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly organizationId: string | undefined;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly apiVersion: string;
  readonly defaultHeaders: Record<string, string>;
  readonly fetchImpl: typeof fetch;
  readonly logger: ((event: LogEvent) => void) | undefined;

  /** ID of the most recent successful (or failed) request, Stripe-style. */
  lastRequestId: string | undefined;

  /** The most recent HTTP response's metadata; undefined before the first one arrives. */
  lastResponse: ResponseInfo | undefined;

  constructor(cfg: TransportConfig) {
    if (!cfg.apiKey) throw new Error("Transcodely: apiKey is required");
    this.apiKey = cfg.apiKey;
    this.organizationId = cfg.organizationId;
    this.baseUrl = (cfg.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = cfg.timeoutMs ?? 30_000;
    this.maxRetries = cfg.maxRetries ?? 3;
    this.apiVersion = cfg.apiVersion ?? API_VERSION;
    this.defaultHeaders = cfg.defaultHeaders ?? {};
    this.fetchImpl = cfg.fetchImpl ?? fetch.bind(globalThis);
    this.logger = cfg.logger;
  }

  /** Invoke a unary RPC and return the parsed response message. */
  async unary<I extends Message<I>, O extends Message<O>>(
    service: Service,
    method: { name: string; I: MessageType<I>; O: MessageType<O>; kind: MethodKind },
    request: I,
    opts: CallOptions = {},
  ): Promise<O> {
    if (method.kind !== MethodKind.Unary) {
      throw new Error(`unary() called for non-unary method ${method.name}`);
    }
    const url = `${this.baseUrl}/${service.typeName}/${method.name}`;
    const body = serialize(request, method.I);
    const isWrite =
      !method.name.startsWith("Get") &&
      !method.name.startsWith("List") &&
      method.name !== "Watch" &&
      !READ_ONLY_METHODS.has(`${service.typeName}/${method.name}`);
    const idempotencyKey = isWrite ? opts.idempotencyKey ?? uuidv4() : undefined;

    return this.withRetry(service.typeName, method.name, opts, async (attempt) => {
      const headers = this.buildHeaders(opts, "application/json", idempotencyKey);
      const ac = this.linkAbort(opts);
      const started = Date.now();
      let response: Response;
      let buf: Uint8Array;
      try {
        response = await this.fetchImpl(url, {
          method: "POST",
          headers,
          body: body as unknown as BodyInit,
          signal: ac.signal,
        });
        const info = this.record(response);
        this.emit({
          service: service.typeName,
          method: method.name,
          attempt,
          durationMs: Date.now() - started,
          status: response.status,
          requestId: this.lastRequestId,
          idempotentReplayed: info.idempotentReplayed,
        });
        // Still inside the try, with the timeout and the caller's signal
        // linked: the connection can fail or stall here just as well.
        buf = new Uint8Array(await response.arrayBuffer());
      } catch (err) {
        throw connectionError(err);
      } finally {
        ac.cleanup();
      }
      if (!response.ok) {
        const text = new TextDecoder().decode(buf);
        let body: unknown = text;
        try {
          body = JSON.parse(text);
        } catch {
          /* keep as text */
        }
        throw mapHttpError({ status: response.status, body, headers: response.headers });
      }
      return deserialize(buf, method.O);
    });
  }

  /** Invoke a server-streaming RPC and yield each response message. */
  async *stream<I extends Message<I>, O extends Message<O>>(
    service: Service,
    method: { name: string; I: MessageType<I>; O: MessageType<O>; kind: MethodKind },
    request: I,
    opts: CallOptions = {},
  ): AsyncIterable<O> {
    if (method.kind !== MethodKind.ServerStreaming) {
      throw new Error(`stream() called for non-streaming method ${method.name}`);
    }
    const url = `${this.baseUrl}/${service.typeName}/${method.name}`;
    const headers = this.buildHeaders(opts, "application/connect+json");
    const body = encodeEnvelope(0, serialize(request, method.I));
    const ac = this.linkAbort(opts);
    try {
      let response: Response;
      let failure: string | undefined;
      try {
        response = await this.fetchImpl(url, {
          method: "POST",
          headers,
          body: body as unknown as BodyInit,
          signal: ac.signal,
        });
        this.record(response);
        if (!response.ok) failure = await response.text();
      } catch (err) {
        throw connectionError(err);
      }

      if (failure !== undefined) {
        let parsed: unknown = failure;
        try {
          parsed = JSON.parse(failure);
        } catch {
          /* keep */
        }
        throw mapHttpError({
          status: response.status,
          body: parsed,
          headers: response.headers,
        });
      }
      if (!response.body) {
        throw connectionError(new Error("server returned no body for streaming response"));
      }
      for await (const frame of readEnvelopes(response.body, ac, opts.signal)) {
        if ((frame.flags & 0x02) !== 0) {
          // End-stream frame: the payload is a JSON object that may contain
          // `error`, and `metadata`, the trailers of the call.
          let parsed: EndStream = {};
          try {
            parsed = (JSON.parse(new TextDecoder().decode(frame.data)) ?? {}) as EndStream;
          } catch {
            /* ignore */
          }
          if (parsed.error) throw mapStreamError(parsed.error, parsed.metadata, response.headers);
          return;
        }
        yield deserialize(frame.data, method.O);
      }
    } finally {
      ac.cleanup();
    }
  }

  private buildHeaders(
    opts: CallOptions,
    contentType: string,
    idempotencyKey?: string,
  ): Headers {
    const h = new Headers();
    h.set("content-type", contentType);
    h.set("connect-protocol-version", "1");
    h.set("authorization", `Bearer ${this.apiKey}`);
    h.set("user-agent", userAgent());
    h.set("x-transcodely-client-user-agent", clientUserAgentJson());
    h.set("transcodely-version", opts.apiVersion ?? this.apiVersion);
    h.set("accept", contentType);
    if (this.organizationId) h.set("x-organization-id", this.organizationId);
    if (idempotencyKey) h.set("idempotency-key", idempotencyKey);
    for (const [k, v] of Object.entries(this.defaultHeaders)) h.set(k, v);
    for (const [k, v] of Object.entries(opts.headers ?? {})) h.set(k, v);
    return h;
  }

  /** Keeps a response's request id and replay marker for `lastRequestId` / `lastResponse`. */
  private record(response: Response): ResponseInfo {
    const requestId = response.headers.get("x-request-id") ?? undefined;
    this.lastRequestId = requestId ?? this.lastRequestId;
    const info: ResponseInfo = {
      requestId,
      httpStatus: response.status,
      idempotentReplayed: response.headers.get("idempotent-replayed")?.toLowerCase() === "true",
    };
    this.lastResponse = info;
    return info;
  }

  private linkAbort(opts: CallOptions): LinkedAbort {
    const ac = new AbortController();
    const timeout = opts.timeoutMs ?? this.timeoutMs;
    const handles: Array<() => void> = [];
    let clearTimer = () => {};
    if (timeout > 0) {
      const t = setTimeout(() => ac.abort(new Error(`request timed out after ${timeout}ms`)), timeout);
      clearTimer = () => clearTimeout(t);
      handles.push(clearTimer);
    }
    if (opts.signal) {
      const onAbort = () => ac.abort(opts.signal!.reason);
      if (opts.signal.aborted) ac.abort(opts.signal.reason);
      else opts.signal.addEventListener("abort", onAbort);
      handles.push(() => opts.signal!.removeEventListener("abort", onAbort));
    }
    return { signal: ac.signal, timed: timeout > 0, clearTimer, cleanup: () => handles.forEach((fn) => fn()) };
  }

  private emit(ev: LogEvent): void {
    if (this.logger) {
      try {
        this.logger(ev);
      } catch {
        /* never let logger errors break the request path */
      }
    }
  }

  private async withRetry<T>(
    service: string,
    method: string,
    opts: CallOptions,
    fn: (attempt: number) => Promise<T>,
  ): Promise<T> {
    const max = opts.maxRetries ?? this.maxRetries;
    let lastError: unknown;
    for (let attempt = 1; attempt <= max + 1; attempt++) {
      try {
        return await fn(attempt);
      } catch (err) {
        lastError = err;
        if (attempt > max || opts.signal?.aborted || !isRetryable(err)) {
          if (err instanceof TranscodelyError) {
            this.emit({
              service,
              method,
              attempt,
              durationMs: 0,
              status: err.httpStatus,
              requestId: err.requestId,
              error: err,
            });
          }
          throw err;
        }
        await sleepBackoff(attempt, err);
      }
    }
    throw lastError;
  }
}

/**
 * Calls whose names do not start with Get or List but that are safe to
 * repeat: reads, and CreatePlaybackToken (it stores nothing; a repeat just
 * mints another token). They carry no Idempotency-Key: the API gates every
 * keyed call that is not a Get/List read, so a retry after a lost response
 * would come back as an `already_exists` replay instead of the answer, and
 * the API would keep the response (for CreatePlaybackToken, a live token) in
 * its idempotency records.
 */
const READ_ONLY_METHODS: ReadonlySet<string> = new Set([
  "transcodely.v1.VideoService/CreatePlaybackToken",
  "transcodely.v1.VideoService/SummarizeViewerProgress",
  "transcodely.v1.ImportService/Preview",
  "transcodely.v1.ImportService/ExportMapping",
]);

function isRetryable(err: unknown): boolean {
  if (!(err instanceof TranscodelyError)) return false;
  if (err instanceof APIConnectionError) return true;
  if (err instanceof RateLimitError) return isRateLimitCode(err.code);
  if (err.httpStatus !== undefined && err.httpStatus >= 500) return true;
  return false;
}

/**
 * Whether a 429's error code names a rate limit, which clears by itself and is
 * worth a retry, rather than a quota refusal (`limit_exceeded`,
 * `queue_limit_exceeded`, `free_trial_unavailable_today`), which waiting does
 * not clear. A code this SDK does not recognize is treated as a quota refusal,
 * so a new one is never retried by default.
 */
function isRateLimitCode(code: string | undefined): boolean {
  if (!code || code === "resource_exhausted") return true;
  return code.includes("rate_limit");
}

async function sleepBackoff(attempt: number, err: unknown): Promise<void> {
  if (err && typeof err === "object" && "retryAfterMs" in err) {
    const retry = (err as { retryAfterMs?: number }).retryAfterMs;
    if (typeof retry === "number" && retry >= 0) {
      await sleep(retry);
      return;
    }
  }
  const base = 250;
  const cap = 2000;
  const expo = Math.min(cap, base * 2 ** (attempt - 1));
  const jitter = expo * (0.5 + Math.random() * 0.5);
  await sleep(jitter);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------- Connect envelope frames (server-streaming) ----------

interface Frame {
  flags: number;
  data: Uint8Array;
}

/** The JSON an end-stream frame carries. */
interface EndStream {
  error?: { code?: string; message?: string };
  metadata?: Record<string, string[]>;
}

/** A request's abort signal: the caller's own, plus the timeout. */
interface LinkedAbort {
  signal: AbortSignal;
  /** Whether a timeout applies (`timeoutMs` is not 0). */
  timed: boolean;
  /** Stops the timeout; the caller's signal stays linked. */
  clearTimer: () => void;
  cleanup: () => void;
}

/**
 * An open stream that delivers nothing for this long is taken for a dead
 * connection. The API sends every few seconds, changed or not.
 */
const STREAM_SILENCE_MS = 30_000;

function encodeEnvelope(flags: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  out[0] = flags & 0xff;
  const view = new DataView(out.buffer as ArrayBuffer);
  view.setUint32(1, payload.length, false);
  out.set(payload, 5);
  return out;
}

/**
 * Splits the body into frames. A connection lost on the way (a failed read, a
 * long silence, an end without the end-stream frame) is an
 * `APIConnectionError`, so a watch reconnects; the caller's own abort is
 * passed on as it is. The request timeout runs until the first bytes arrive.
 */
async function* readEnvelopes(
  stream: ReadableStream<Uint8Array>,
  ac: LinkedAbort,
  callerSignal: AbortSignal | undefined,
): AsyncIterable<Frame> {
  const reader = stream.getReader();
  let buf: Uint8Array = new Uint8Array(0);
  let started = false;
  const read = async () => {
    let silence: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!started || !ac.timed) return await reader.read();
      // Only the wait counts, not the time the caller spends on an event.
      return await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          silence = setTimeout(
            () => reject(new Error(`stream sent nothing for ${STREAM_SILENCE_MS}ms`)),
            STREAM_SILENCE_MS,
          );
        }),
      ]);
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      // The answer opened but nothing came: something between here and the API
      // holds streams back, and connecting again would only wait again.
      if (!started && ac.signal.aborted) {
        throw new TranscodelyError({ message: err instanceof Error ? err.message : String(err), cause: err });
      }
      throw connectionError(err);
    } finally {
      clearTimeout(silence);
    }
  };
  try {
    while (true) {
      const { value, done } = await read();
      if (value && value.length > 0) {
        if (!started) ac.clearTimer();
        started = true;
        buf = concat(buf, value as Uint8Array);
      }
      while (buf.length >= 5) {
        const flags = buf[0]!;
        const len = new DataView(buf.buffer as ArrayBuffer, buf.byteOffset + 1, 4).getUint32(0, false);
        if (buf.length < 5 + len) break;
        const data = buf.slice(5, 5 + len);
        buf = buf.slice(5 + len);
        yield { flags, data };
      }
      if (done) {
        throw connectionError(
          new Error(buf.length > 0 ? "stream ended with partial frame" : "stream ended without an end-stream frame"),
        );
      }
    }
  } finally {
    // Whoever stops reading is done with the connection: close it. Not
    // awaited, since a body may take its time to cancel.
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
