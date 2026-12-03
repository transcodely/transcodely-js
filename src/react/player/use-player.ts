import { useEffect, useRef, useState, type RefObject } from "react";

import {
  Player,
  type PlayerCompletedEvent,
  type PlayerErrorEvent,
  type PlayerEventMap,
  type PlayerEventName,
  type PlayerPlaybackEvent,
  type PlayerReadyEvent,
} from "@transcodely/sdk/player";

/** Callbacks for the player's events. The latest ones are always called; changing them re-attaches nothing. */
export interface TranscodelyPlayerEvents {
  onReady?: (event: PlayerReadyEvent) => void;
  onPlay?: (event: PlayerPlaybackEvent) => void;
  onPause?: (event: PlayerPlaybackEvent) => void;
  onEnded?: (event: PlayerPlaybackEvent) => void;
  onSeeked?: (event: PlayerPlaybackEvent) => void;
  /** About every 250 ms while playing; `percent` is `seconds / duration`. */
  onTimeUpdate?: (event: PlayerPlaybackEvent) => void;
  /** About every second while playing, and on pause, seek and end; `percent` is the played share. */
  onProgress?: (event: PlayerPlaybackEvent) => void;
  /** Once per page load, when the played share first reaches the threshold. */
  onCompleted?: (event: PlayerCompletedEvent) => void;
  onError?: (event: PlayerErrorEvent) => void;
}

export const EVENT_PROPS: readonly [PlayerEventName, keyof TranscodelyPlayerEvents][] = [
  ["ready", "onReady"],
  ["play", "onPlay"],
  ["pause", "onPause"],
  ["ended", "onEnded"],
  ["seeked", "onSeeked"],
  ["timeupdate", "onTimeUpdate"],
  ["progress", "onProgress"],
  ["completed", "onCompleted"],
  ["error", "onError"],
];

/**
 * Attaches a {@link Player} to an iframe you render yourself (its `src` a
 * hosted player page) and calls `events` as it reports. Returns the player
 * once mounted, null before that and on the server. The player is destroyed
 * on unmount.
 */
export function useTranscodelyPlayer(
  iframe: RefObject<HTMLIFrameElement | null>,
  events: TranscodelyPlayerEvents = {},
): Player | null {
  const latest = useRef(events);
  latest.current = events;
  const [player, setPlayer] = useState<Player | null>(null);

  useEffect(() => {
    const el = iframe.current;
    if (!el) return;
    const p = new Player(el);
    const offs = EVENT_PROPS.map(([name, prop]) =>
      p.on(name, (data: PlayerEventMap[typeof name]) => {
        (latest.current[prop] as ((d: typeof data) => void) | undefined)?.(data);
      }),
    );
    setPlayer(p);
    return () => {
      for (const off of offs) off();
      p.destroy();
      setPlayer(null);
    };
  }, [iframe]);

  return player;
}
