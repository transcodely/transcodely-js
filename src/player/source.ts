import { Player } from "./client.js";
import { playerUrl, type PlayerUrlOptions } from "./url.js";

/**
 * Where the playback token comes from. Mint tokens on your server (with
 * `signPlaybackToken` or `client.videos.createPlaybackToken`) and hand them to
 * the browser; the signing secret never belongs in a page.
 */
export interface PlayerTokenSource {
  /** A token you already have. */
  token?: string;
  /**
   * A URL on your own site that answers a GET with a fresh token, as JSON
   * `{ "token": "ptk_…" }` or as the bare token in plain text. Sent with the
   * page's cookies (same origin), so your endpoint can check who is asking.
   */
  tokenUrl?: string;
  /** Returns a fresh token; wins over `tokenUrl` and `token`. */
  getToken?: () => string | Promise<string>;
}

export interface PlayerSourceOptions extends Omit<PlayerUrlOptions, "token">, PlayerTokenSource {}

/** Whether a token can be fetched again when the current one expires. */
export function canRefreshToken(source: PlayerTokenSource): boolean {
  return typeof source.getToken === "function" || typeof source.tokenUrl === "string";
}

/** The token to load the player with: fetched fresh when the source can, else the given one. */
export async function fetchPlayerToken(source: PlayerTokenSource, signal?: AbortSignal): Promise<string | undefined> {
  let token: unknown = source.token;
  if (typeof source.getToken === "function") {
    token = await source.getToken();
  } else if (typeof source.tokenUrl === "string") {
    const res = await fetch(source.tokenUrl, {
      credentials: "same-origin",
      headers: { accept: "application/json, text/plain" },
      signal,
    });
    if (!res.ok) throw new Error(`Transcodely player: tokenUrl answered ${res.status}`);
    const text = (await res.text()).trim();
    token = text.startsWith("{") ? (JSON.parse(text) as { token?: unknown }).token : text;
  }
  if (token === undefined || token === null || token === "") return undefined;
  if (typeof token !== "string") throw new TypeError("Transcodely player: the token must be a string");
  return token;
}

/** The player page URL, with a freshly fetched token when the source has one. */
export async function resolvePlayerSrc(options: PlayerSourceOptions, signal?: AbortSignal): Promise<string> {
  // Refuse an unsafe destination before asking anyone for a token. The
  // placeholder token makes the same check playerUrl applies to a real one.
  playerUrl({ ...options, token: canRefreshToken(options) || options.token ? "ptk_" : undefined });
  const token = await fetchPlayerToken(options, signal);
  return playerUrl({ ...options, ...(token !== undefined && { token }) });
}

/**
 * Keeps an iframe playing past its token: when the player reports `expired`
 * and the source can mint another token, loads the player again with a fresh
 * one at the position it had reached. At most one reload per successful load,
 * so a token endpoint answering with stale tokens cannot loop. Returns a
 * function that stops it.
 */
export function refreshOnExpiry(
  player: Player,
  options: () => PlayerSourceOptions,
  load: (src: string) => void,
  onError?: (err: unknown) => void,
): () => void {
  let seconds = 0;
  let armed = true;
  let stopped = false;
  const track = ({ seconds: s }: { seconds: number }) => {
    if (s > 0) seconds = s;
  };
  const offs = [
    player.on("timeupdate", track),
    player.on("progress", track),
    player.on("ready", () => {
      armed = true;
    }),
    player.on("error", ({ code }) => {
      const current = options();
      if (code !== "expired" || !armed || !canRefreshToken(current)) return;
      armed = false;
      resolvePlayerSrc({ ...current, start: seconds > 0 ? seconds : current.start }).then(
        (src) => stopped || load(src),
        (err: unknown) => stopped || onError?.(err),
      );
    }),
  ];
  return () => {
    stopped = true;
    for (const off of offs) off();
  };
}
