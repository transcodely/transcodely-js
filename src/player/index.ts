/**
 * `@transcodely/sdk/player`: the hosted player in your page, with no
 * dependencies and nothing run at import time.
 *
 * - {@link Player}: a client for an `<iframe>` showing the hosted player.
 * - {@link register}: defines the `<transcodely-player>` custom element.
 * - {@link playerUrl}: the player page URL for an iframe `src`.
 */
export { Player, TranscodelyPlayerError } from "./client.js";
export type { PlayerErrorName, PlayerOptions } from "./client.js";
export { PLAYER_ELEMENT_TAG, register } from "./element.js";
export type { TranscodelyPlayerElement, TranscodelyPlayerEventMap } from "./element.js";
export { CALL_TIMEOUT_MS, DEFAULT_PLAYER_ORIGIN, PLAYER_EVENTS } from "./protocol.js";
export type {
  PlayerCaption,
  PlayerCommand,
  PlayerCompletedEvent,
  PlayerErrorCode,
  PlayerErrorEvent,
  PlayerEventMap,
  PlayerEventName,
  PlayerMessage,
  PlayerPlaybackEvent,
  PlayerReadyEvent,
  PlayerStateMessage,
} from "./protocol.js";
export { canRefreshToken, fetchPlayerToken, refreshOnExpiry, resolvePlayerSrc } from "./source.js";
export type { PlayerSourceOptions, PlayerTokenSource } from "./source.js";
export { playerUrl } from "./url.js";
export type { PlayerUrlOptions } from "./url.js";
