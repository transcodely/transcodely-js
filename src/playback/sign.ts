/**
 * Local playback-token signer: mint a `ptk_…` token on your own server with
 * one of the app's playback signing keys, with no network call. The token
 * lets one viewer watch one video in the hosted player, including a private
 * video. `client.videos.createPlaybackToken` mints the same token through the
 * API instead.
 *
 * A token is a compact JWS (JWT) signed with HS256, prefixed `ptk_`:
 *
 *     ptk_<base64url(header)>.<base64url(claims)>.<base64url(signature)>
 *
 * The header is `{"alg":"HS256","kid":"<key id>","typ":"JWT"}`. The claims
 * are `vid`, `sub`, `exp`, `ovl`, `mr`, `cmp`, in that order, with unset
 * optional claims left out. The HMAC key is the key's whole secret string
 * (`pss_` prefix included) as UTF-8 bytes; it is never base64-decoded.
 *
 * The JSON is encoded exactly as the API's own signer encodes it (compact,
 * `<`, `>`, `&` and `/` literal, non-ASCII as UTF-8, U+2028 and U+2029 escaped
 * as `\u2028` / `\u2029`), so a token signed here is byte-identical to one the
 * API would sign from the same inputs.
 *
 * Uses `node:crypto` for the HMAC, the same as webhook signature
 * verification, so it runs wherever {@link verifySignature} runs: Node, Bun,
 * Deno, and edge runtimes with Node compatibility (Cloudflare Workers with
 * `nodejs_compat`, Vercel Edge).
 */

import { createHmac } from "node:crypto";

import { InvalidRequestError } from "../errors.js";

/** The literal prefix of every playback token. */
export const PLAYBACK_TOKEN_PREFIX = "ptk_";

/** Default token lifetime in seconds (4 hours), as `CreatePlaybackToken` uses. */
export const DEFAULT_PLAYBACK_TOKEN_EXPIRES_IN = 14400;
/** Shortest accepted token lifetime in seconds. */
export const MIN_PLAYBACK_TOKEN_EXPIRES_IN = 60;
/** Longest accepted token lifetime in seconds (24 hours). */
export const MAX_PLAYBACK_TOKEN_EXPIRES_IN = 86400;

/** The renditions a token can cap playback at (the token's `mr`), lowest first. */
export const PLAYBACK_MAX_RESOLUTIONS = ["480p", "720p", "1080p", "1440p", "2160p"] as const;

/** One of {@link PLAYBACK_MAX_RESOLUTIONS}. */
export type PlaybackMaxResolution = (typeof PLAYBACK_MAX_RESOLUTIONS)[number];

const MAX_VIEWER_ID_CHARS = 128;
const MAX_VIEWER_ID_JSON_BYTES = 512;
const MAX_OVERLAY_CHARS = 80;
const MAX_KEY_ID_BYTES = 64;
const MIN_COMPLETE_AT = 0.1;
const MAX_COMPLETE_AT = 1.0;

export interface SignPlaybackTokenParams {
  /** The signing key's id (`psk_…`). Goes in the token header's `kid`. */
  keyId: string;
  /**
   * The signing key's secret (`pss_…`), exactly as `playbackSigningKeys.create`
   * or `rotate` returned it. Used verbatim as UTF-8; never decoded.
   */
  secret: string;
  /** The video the token plays (`vid_…`). */
  videoId: string;
  /**
   * Your own opaque identifier for the viewer (the token's `sub`): 1 to 128
   * characters, at most 512 bytes once JSON-encoded, no control characters.
   * Enables server-side viewer progress and cross-device resume. Not an email
   * address or a name: anyone who sees the player URL can read it.
   */
  viewerId?: string;
  /**
   * Token lifetime in seconds, a whole number from 60 to 86400 (24 hours).
   * Default 14400 (4 hours). Playback that runs past the expiry stops.
   */
  expiresIn?: number;
  /**
   * Text the player draws over the video (the token's `ovl`), 1 to 80
   * characters, for example the viewer's email address. Visible to anyone
   * who sees the player URL.
   */
  overlayText?: string;
  /** Highest rendition the player may select (the token's `mr`). Omit for no cap. */
  maxResolution?: PlaybackMaxResolution;
  /**
   * The share of the video the viewer must play before their progress record
   * becomes completed and `video.viewer.completed` fires (the token's `cmp`),
   * 0.1 to 1.0. The server uses 0.9 when omitted.
   */
  completeAt?: number;
  /** Clock override (Unix seconds). Defaults to `Date.now() / 1000`. Useful for tests. */
  now?: () => number;
}

/**
 * Sign a playback token locally. Returns the `ptk_…` token; pass it to the
 * player page as `?token=`:
 * `https://play.transcodely.com/v/{videoId}?token=ptk_…`.
 *
 * Throws {@link InvalidRequestError} (locally, no request is made) when an
 * input is outside the limits the API enforces. The error names the field
 * and never contains the secret or any other input value.
 *
 * @example
 * ```ts
 * import { signPlaybackToken } from "@transcodely/sdk";
 *
 * const token = signPlaybackToken({
 *   keyId: process.env.TRANSCODELY_PLAYBACK_KEY_ID!,
 *   secret: process.env.TRANSCODELY_PLAYBACK_SECRET!,
 *   videoId: "vid_a1b2c3d4e5f6g7",
 *   viewerId: "user_8841",
 *   overlayText: "ana@example.com",
 * });
 * ```
 */
export function signPlaybackToken(params: SignPlaybackTokenParams): string {
  const { keyId, secret, videoId, viewerId, overlayText, maxResolution, completeAt } = params;

  if (typeof keyId !== "string" || keyId === "") refuse("keyId", "is required");
  if (!isWellFormed(keyId) || utf8Length(keyId) > MAX_KEY_ID_BYTES) {
    refuse("keyId", "must be a playback signing key id (psk_…)");
  }
  if (typeof secret !== "string" || secret === "") refuse("secret", "is required");
  if (!isWellFormed(secret)) refuse("secret", "must be the secret exactly as it was returned");
  if (typeof videoId !== "string" || videoId === "") refuse("videoId", "is required");
  if (!isWellFormed(videoId)) refuse("videoId", "must be a video id (vid_…)");

  const expiresIn = params.expiresIn ?? DEFAULT_PLAYBACK_TOKEN_EXPIRES_IN;
  if (
    typeof expiresIn !== "number" ||
    !Number.isInteger(expiresIn) ||
    expiresIn < MIN_PLAYBACK_TOKEN_EXPIRES_IN ||
    expiresIn > MAX_PLAYBACK_TOKEN_EXPIRES_IN
  ) {
    refuse(
      "expiresIn",
      `must be a whole number of seconds from ${MIN_PLAYBACK_TOKEN_EXPIRES_IN} to ${MAX_PLAYBACK_TOKEN_EXPIRES_IN}`,
    );
  }

  if (viewerId !== undefined) {
    if (typeof viewerId !== "string" || !isWellFormed(viewerId)) {
      refuse("viewerId", "must be valid text with no control characters");
    }
    const n = codePointLength(viewerId);
    if (n < 1 || n > MAX_VIEWER_ID_CHARS) {
      refuse("viewerId", `must be 1 to ${MAX_VIEWER_ID_CHARS} characters`);
    }
    if (hasControlCharacter(viewerId)) {
      refuse(
        "viewerId",
        "must not contain control characters (such as NUL, tab or line breaks): use an id of letters, digits, '-' and '_'",
      );
    }
    if (utf8Length(jsonString(viewerId)) - 2 > MAX_VIEWER_ID_JSON_BYTES) {
      refuse(
        "viewerId",
        `is longer than ${MAX_VIEWER_ID_JSON_BYTES} bytes once JSON-encoded: use an id of letters, digits, '-' and '_'`,
      );
    }
  }

  if (overlayText !== undefined) {
    if (typeof overlayText !== "string" || !isWellFormed(overlayText)) {
      refuse("overlayText", "must be valid text");
    }
    const n = codePointLength(overlayText);
    if (n < 1 || n > MAX_OVERLAY_CHARS) {
      refuse("overlayText", `must be 1 to ${MAX_OVERLAY_CHARS} characters`);
    }
  }

  if (
    maxResolution !== undefined &&
    !(PLAYBACK_MAX_RESOLUTIONS as readonly string[]).includes(maxResolution)
  ) {
    refuse("maxResolution", `must be one of ${PLAYBACK_MAX_RESOLUTIONS.join(", ")}`);
  }

  if (
    completeAt !== undefined &&
    (typeof completeAt !== "number" ||
      !Number.isFinite(completeAt) ||
      completeAt < MIN_COMPLETE_AT ||
      completeAt > MAX_COMPLETE_AT)
  ) {
    refuse("completeAt", `must be a number from ${MIN_COMPLETE_AT.toFixed(1)} to ${MAX_COMPLETE_AT.toFixed(1)}`);
  }

  const nowSeconds = Math.floor((params.now ?? (() => Date.now() / 1000))());
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds <= 0) refuse("now", "must return Unix seconds");
  const exp = nowSeconds + expiresIn;

  // Key order is the API's: header alg, kid, typ; claims vid, sub, exp, ovl,
  // mr, cmp. Built by hand so the order and escaping never depend on the
  // runtime's object handling.
  const header = `{"alg":"HS256","kid":${jsonString(keyId)},"typ":"JWT"}`;
  let claims = `{"vid":${jsonString(videoId)}`;
  if (viewerId !== undefined) claims += `,"sub":${jsonString(viewerId)}`;
  claims += `,"exp":${exp}`;
  if (overlayText !== undefined) claims += `,"ovl":${jsonString(overlayText)}`;
  if (maxResolution !== undefined) claims += `,"mr":${jsonString(maxResolution)}`;
  if (completeAt !== undefined) claims += `,"cmp":${JSON.stringify(completeAt)}`;
  claims += "}";

  const signingInput = `${base64url(header)}.${base64url(claims)}`;
  const signature = createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(signingInput, "utf8")
    .digest("base64url");
  return `${PLAYBACK_TOKEN_PREFIX}${signingInput}.${signature}`;
}

/** Throws the signer's validation error. Names the field; never echoes a value. */
function refuse(field: string, rule: string): never {
  const description = `${field} ${rule}`;
  throw new InvalidRequestError({
    message: `signPlaybackToken: ${description}`,
    code: "parameter_invalid",
    errors: [{ field, description }],
  });
}

/**
 * JSON string literal encoded as the API's Go encoder writes it with HTML
 * escaping off: identical to `JSON.stringify` except that U+2028 and U+2029
 * are escaped (Go always escapes them; `JSON.stringify` does not).
 */
function jsonString(s: string): string {
  return JSON.stringify(s).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function base64url(s: string): string {
  return Buffer.from(s, "utf8").toString("base64url");
}

function utf8Length(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** Characters as the API counts them: Unicode code points, not UTF-16 units. */
function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/** C0 controls, DEL and C1 controls (Go's unicode.IsControl). */
function hasControlCharacter(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c <= 0x1f || (c >= 0x7f && c <= 0x9f)) return true;
  }
  return false;
}

/** No lone surrogates: the string has a UTF-8 form (the API requires valid UTF-8). */
function isWellFormed(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return false;
    }
  }
  return true;
}
