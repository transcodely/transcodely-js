import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import {
  Player,
  canRefreshToken,
  playerUrl,
  refreshOnExpiry,
  resolvePlayerSrc,
  type PlayerSourceOptions,
} from "@transcodely/sdk/player";

import { useTranscodelyPlayer, type TranscodelyPlayerEvents } from "./use-player.js";

export interface TranscodelyPlayerProps extends PlayerSourceOptions, TranscodelyPlayerEvents {
  /** The iframe's accessible name. Default "Video player". */
  title?: string;
  className?: string;
  /** Merged over the default: full width, 16:9, no border. */
  style?: CSSProperties;
}

/** What a `ref` on {@link TranscodelyPlayer} gets: the player's methods. They reject until it is mounted. */
export interface TranscodelyPlayerHandle {
  /** The client for the iframe, or null before mount and after unmount. */
  readonly player: Player | null;
  ready(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  /** Seeks; resolves with the seconds actually set. */
  seek(seconds: number): Promise<number>;
  getCurrentTime(): Promise<number>;
  getDuration(): Promise<number>;
  getPaused(): Promise<boolean>;
  getEnded(): Promise<boolean>;
  getMuted(): Promise<boolean>;
  setMuted(muted: boolean): Promise<boolean>;
  getPercentPlayed(): Promise<number>;
  getVideoId(): Promise<string>;
  getCaptions(): Promise<string | null>;
  setCaptions(language: string | null): Promise<void>;
}

const BOX: CSSProperties = { display: "block", width: "100%", aspectRatio: "16 / 9", border: 0 };

/**
 * The hosted player as a React component. With `token` (or no token) the
 * iframe `src` is known at render, server rendering included; with
 * `getToken` or `tokenUrl` it is fetched after mount, and fetched again when
 * the player reports the token expired, resuming where the viewer was.
 */
export const TranscodelyPlayer = /* @__PURE__ */ forwardRef<TranscodelyPlayerHandle, TranscodelyPlayerProps>(
  function TranscodelyPlayer(props, ref) {
    const { title, className, style, videoId, src: source, token, tokenUrl, autoplay, muted, loop, start, completeAt, origin } = props;
    const latest = useRef(props);
    latest.current = props;
    const iframe = useRef<HTMLIFrameElement>(null);
    const fetches = canRefreshToken(props);
    const [fetched, setFetched] = useState<{ key: string; src: string }>();
    const key = JSON.stringify([videoId, source, token, tokenUrl, autoplay, muted, loop, start, completeAt, origin]);

    const player = useTranscodelyPlayer(iframe, props);

    useEffect(() => {
      if (!fetches || !(videoId || source)) return;
      const ac = new AbortController();
      resolvePlayerSrc(latest.current, ac.signal).then(
        (src) => ac.signal.aborted || setFetched({ key, src }),
        (cause: unknown) => ac.signal.aborted || latest.current.onError?.({ code: "load_failed", cause }),
      );
      return () => ac.abort();
    }, [fetches, key]);

    useEffect(() => {
      if (!player) return;
      return refreshOnExpiry(
        player,
        () => latest.current,
        (src) => setFetched({ key, src }),
        (cause) => latest.current.onError?.({ code: "load_failed", cause }),
      );
    }, [player, key]);

    const live = useRef(player);
    live.current = player;
    useImperativeHandle(ref, () => {
      const call = <T,>(fn: (p: Player) => Promise<T>): Promise<T> =>
        live.current ? fn(live.current) : Promise.reject(new Error("Transcodely player: not mounted"));
      return {
        get player() {
          return live.current;
        },
        ready: () => call((p) => p.ready()),
        play: () => call((p) => p.play()),
        pause: () => call((p) => p.pause()),
        seek: (s) => call((p) => p.setCurrentTime(s)),
        getCurrentTime: () => call((p) => p.getCurrentTime()),
        getDuration: () => call((p) => p.getDuration()),
        getPaused: () => call((p) => p.getPaused()),
        getEnded: () => call((p) => p.getEnded()),
        getMuted: () => call((p) => p.getMuted()),
        setMuted: (m) => call((p) => p.setMuted(m)),
        getPercentPlayed: () => call((p) => p.getPercentPlayed()),
        getVideoId: () => call((p) => p.getVideoId()),
        getCaptions: () => call((p) => p.getCaptions()),
        setCaptions: (l) => call((p) => p.setCaptions(l)),
      };
    }, []);

    // No video yet (data still loading) renders an iframe without a src; an
    // unsafe src renders none either and is reported from an effect, since
    // render must not call back.
    let src: string | undefined;
    let invalid: unknown;
    if (fetches) src = fetched?.key === key ? fetched.src : undefined;
    else if (videoId || source) {
      try {
        src = playerUrl({ videoId, src: source, token, autoplay, muted, loop, start, completeAt, origin });
      } catch (err) {
        invalid = err;
      }
    }
    const invalidKey = invalid === undefined ? undefined : key;
    useEffect(() => {
      if (invalidKey !== undefined) latest.current.onError?.({ code: "load_failed", cause: invalid });
    }, [invalidKey]);

    return (
      <iframe
        ref={iframe}
        src={src}
        title={title ?? "Video player"}
        className={className}
        style={{ ...BOX, ...style }}
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
        data-transcodely-player=""
      />
    );
  },
);
