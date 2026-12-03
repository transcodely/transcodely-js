/**
 * The hosted player's postMessage protocol, as the player page speaks it
 * (the "Embed API" section of the Videos API reference). The page at
 * `https://play.transcodely.com/v/<video id>` takes commands from the window
 * that embeds it and posts events back. Nothing here touches the DOM.
 */

/** Where the hosted player lives unless you serve it from your own domain. */
export const DEFAULT_PLAYER_ORIGIN = "https://play.transcodely.com";

/** Every method call (including the wait for ready) gives up after this, in ms. */
export const CALL_TIMEOUT_MS = 10_000;

/** A caption track the player can show, as listed in the ready event. */
export interface PlayerCaption {
  /** Language code, as passed to `setCaptions`. */
  language: string;
  label: string;
}

/** Why playback gave up. `expired`: the playback token ran out; load the player with a fresh one. */
export type PlayerErrorCode = "expired" | "load_failed";

export interface PlayerReadyEvent {
  videoId: string;
  /** Seconds. */
  duration: number;
  /**
   * The video's caption tracks. Present when the player announced ready
   * after this client attached; absent when the client found an already
   * ready player.
   */
  captions?: PlayerCaption[];
}

/**
 * `seconds` is the playhead position. In `timeupdate`, `percent` is
 * `seconds / duration`; in every other event it is the played share: how much
 * of the video was actually played, 0 to 1.
 */
export interface PlayerPlaybackEvent {
  seconds: number;
  duration: number;
  percent: number;
}

export interface PlayerCompletedEvent {
  /** Played share, 0 to 1. */
  percent: number;
  /** The share that completes the video in the browser (`complete_at`, the token's `cmp`, or 0.9). */
  threshold: number;
  /** The viewer had completed the video on an earlier visit (token with a viewer id). */
  previously: boolean;
}

export interface PlayerErrorEvent {
  code: PlayerErrorCode;
  /** Set when the player could not be loaded because fetching its token failed. */
  cause?: unknown;
}

/** Event name to payload. Names follow the `player.v1.js` script. */
export interface PlayerEventMap {
  ready: PlayerReadyEvent;
  play: PlayerPlaybackEvent;
  pause: PlayerPlaybackEvent;
  ended: PlayerPlaybackEvent;
  seeked: PlayerPlaybackEvent;
  /** About every 250 ms while playing. */
  timeupdate: PlayerPlaybackEvent;
  /** About every second while playing, and on pause, seek and end. */
  progress: PlayerPlaybackEvent;
  /** Once per page load, when the played share first reaches the threshold. */
  completed: PlayerCompletedEvent;
  error: PlayerErrorEvent;
}

export type PlayerEventName = keyof PlayerEventMap;

/** Every event name, in a stable order. */
export const PLAYER_EVENTS: readonly PlayerEventName[] = [
  "ready",
  "play",
  "pause",
  "ended",
  "seeked",
  "timeupdate",
  "progress",
  "completed",
  "error",
];

/** Commands the page accepts (page to player). Any may carry a `request_id` the reply echoes. */
export type PlayerCommand = { request_id?: string } & (
  | { type: "transcodely:seek"; seconds: number }
  | { type: "transcodely:play" }
  | { type: "transcodely:pause" }
  | { type: "transcodely:mute" }
  | { type: "transcodely:unmute" }
  | { type: "transcodely:captions"; language: string | null }
  | { type: "transcodely:get-state" }
);

/** The `transcodely:state` message (player to page). */
export interface PlayerStateMessage {
  type: "transcodely:state";
  videoId: string;
  currentTime: number;
  duration: number;
  paused: boolean;
  playing: boolean;
  ended: boolean;
  muted: boolean;
  autoplay: boolean;
  loop: boolean;
  /** Language of the showing caption track, or null when captions are off. */
  captions: string | null;
  percentPlayed: number;
  ready: boolean;
  /** What prompted an unsolicited state message; absent on a `get-state` reply. */
  event?: "play" | "pause" | "ended" | "seeked" | "volumechange" | "captionschange" | "timeupdate";
  request_id?: string;
}

/** Events the page posts (player to page). */
export type PlayerMessage =
  | { type: "transcodely:ready"; videoId: string; duration: number; captions: PlayerCaption[] }
  | PlayerStateMessage
  | { type: "transcodely:error"; videoId: string; code: PlayerErrorCode }
  | { type: "transcodely:ack"; request_id: string; ok: boolean; error?: "play_rejected" | "not_ready" }
  | { type: "transcodely:progress"; videoId: string; seconds: number; duration: number; percent: number }
  | { type: "transcodely:completed"; videoId: string; percent: number; threshold: number; previously: boolean };
