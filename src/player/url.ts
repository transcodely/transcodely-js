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
  /** The player's origin, when it is not `https://play.transcodely.com`. */
  origin?: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]+$/;

/** Builds the URL of the hosted player page, for an iframe's `src`. */
export function playerUrl(options: PlayerUrlOptions): string {
  let url: URL;
  if (options.src) {
    url = new URL(options.src);
  } else if (options.videoId && VIDEO_ID.test(options.videoId)) {
    url = new URL(`/v/${options.videoId}`, options.origin ?? DEFAULT_PLAYER_ORIGIN);
  } else {
    throw new TypeError(
      options.videoId ? `Invalid video id: ${JSON.stringify(options.videoId)}` : "playerUrl needs a videoId or a src",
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
