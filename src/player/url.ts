import { DEFAULT_PLAYER_ORIGIN } from "./protocol.js";

/** What the player page URL can carry. Everything is optional except a video. */
export interface PlayerUrlOptions {
  /** The video, `vid_…`. Either this or `src`. */
  videoId?: string;
  /**
   * A full player page URL, such as a video's `embedUrl` or the `playerUrl`
   * from `createPlaybackToken`. Its query parameters are kept; the options
   * below are added to it.
   */
  src?: string;
  /** A playback token, `ptk_…`: needed for a private video, and for viewer progress. */
  token?: string;
  /** Start at this second (`?t=`; whole seconds). */
  start?: number;
  /** Start playing as soon as possible. Browsers allow this only muted, so the player starts muted. */
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  /** Played share, 0.1 to 1.0, at which the browser's `completed` event fires (`?complete_at=`). */
  completeAt?: number;
  /**
   * The player's origin, when it is not `https://play.transcodely.com`. A
   * token is only ever sent to the default origin or to this one, never to
   * another host a `src` names. That makes `origin` exactly as trusted as the
   * token source: whoever sets it receives the viewer's playback token, so
   * set it from your own code or config, never from page input.
   */
  origin?: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Parses an absolute https URL (http only on localhost) with no user name or
 * password in it; anything else is a TypeError.
 */
function safeUrl(value: string, what: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`Transcodely player: ${what} must be an absolute https URL`);
  }
  // A user name or password in the URL would ride along on every request the
  // iframe makes (and sit in its src for any script to read). Refused, and
  // not quoted back.
  if (url.username || url.password) {
    throw new TypeError(`Transcodely player: ${what} must not contain a user name or password`);
  }
  if (url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) return url;
  throw new TypeError(`Transcodely player: ${what} must be an https URL (http only on localhost), got ${url.protocol}`);
}

const VIDEO_ID = /^[A-Za-z0-9_-]+$/;

/**
 * Builds the URL of the hosted player page, for an iframe's `src`. Throws a
 * TypeError for a `src` or `origin` that is not https (http is allowed on
 * localhost) or that carries a user name or password, and for a `token`
 * bound for a host other than the default player origin or the `origin` you
 * set.
 */
export function playerUrl(options: PlayerUrlOptions): string {
  const origin = safeUrl(options.origin ?? DEFAULT_PLAYER_ORIGIN, "origin").origin;
  let url: URL;
  if (options.src) {
    url = safeUrl(options.src, "src");
  } else if (options.videoId && VIDEO_ID.test(options.videoId)) {
    url = new URL(`/v/${options.videoId}`, origin);
  } else {
    throw new TypeError(
      options.videoId ? `Invalid video id: ${JSON.stringify(options.videoId)}` : "playerUrl needs a videoId or a src",
    );
  }
  if (options.token && url.origin !== origin) {
    throw new TypeError(
      `Transcodely player: not sending the playback token to ${url.origin}; set \`origin\` to that player's origin if it is yours`,
    );
  }
  const q = url.searchParams;
  if (options.token) q.set("token", options.token);
  if (options.start !== undefined && Number.isFinite(options.start) && options.start >= 1) {
    q.set("t", String(Math.floor(options.start)));
  }
  if (options.autoplay) q.set("autoplay", "1");
  if (options.muted) q.set("muted", "1");
  if (options.loop) q.set("loop", "1");
  if (options.completeAt !== undefined && Number.isFinite(options.completeAt)) {
    q.set("complete_at", String(options.completeAt));
  }
  return url.toString();
}
