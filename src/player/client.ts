/**
 * A client for one embedded hosted player: promise-returning methods and
 * typed events over the player page's postMessage protocol. It behaves as
 * the `player.v1.js` script served from the player's own domain does, with
 * the same method and event names, without loading that script.
 *
 * Security: a message is accepted only when its `source` is this player's own
 * iframe window AND its `origin` is the origin of that iframe's `src`, so two
 * players on one page never hear each other and no other frame can speak for
 * the player. Commands are posted with that origin as the target.
 *
 * Nothing runs at import time; `window` is first read by the constructor.
 */

import {
  CALL_TIMEOUT_MS,
  type PlayerCaption,
  type PlayerCommand,
  type PlayerEventMap,
  type PlayerEventName,
} from "./protocol.js";

export interface PlayerOptions {
  /** How long any call, including the wait for ready, waits before rejecting. Default 10 000 ms. */
  timeoutMs?: number;
}

/** `name` tells the failures apart, as with the `player.v1.js` script. */
export type PlayerErrorName = "TimeoutError" | "DestroyedError" | "PlayRejected" | "PlayerError";

export class TranscodelyPlayerError extends Error {
  override readonly name: PlayerErrorName;
  constructor(name: PlayerErrorName, message: string) {
    super(message);
    this.name = name;
  }
}

type Msg = Record<string, unknown> & { type: string };
type Listener = (data: never) => void;
type Pending = {
  command: PlayerCommand;
  timer: ReturnType<typeof setTimeout>;
  reject: (e: Error) => void;
  onReply: (msg: Msg) => void;
};
type HostWindow = Pick<Window, "addEventListener" | "removeEventListener"> & {
  MutationObserver?: typeof MutationObserver;
};

const registry = new WeakMap<object, Player>();
let sequence = 0;

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const fail = (name: PlayerErrorName, message: string) => new TranscodelyPlayerError(name, `Transcodely player: ${message}`);
const destroyed = () => fail("DestroyedError", "destroyed");

/**
 * One instance per iframe: constructing a second over the same iframe returns
 * the first, and the second call's options are ignored. Call `destroy()` first
 * to attach with other options.
 */
export class Player {
  #iframe!: HTMLIFrameElement;
  #host!: HostWindow;
  #timeoutMs = CALL_TIMEOUT_MS;
  #listeners = new Map<string, Set<Listener>>();
  #pending = new Map<string, Pending>();
  #waiters: (() => void)[] = [];
  #ready = false;
  #destroyed = false;
  #videoId = "";
  #duration = 0;
  #readyFor: string | null = null;
  #docSrc = "";
  #generation = 0;
  #awaiting = false;
  #readyThisGeneration = false;
  #observer: MutationObserver | null = null;
  #onMessage = (event: MessageEvent): void => this.#receive(event);
  #onLoad = (): void => {
    // The load of this generation's document changes nothing; a reload of the
    // same src is a new document.
    if (this.#iframe.src !== this.#docSrc || !this.#readyThisGeneration) this.#newDocument();
    else this.#handshake();
  };

  constructor(iframe: HTMLIFrameElement, options: PlayerOptions = {}) {
    if (!iframe || (iframe as { tagName?: unknown }).tagName !== "IFRAME") {
      throw new TypeError("Transcodely player: expected an <iframe> element");
    }
    const existing = registry.get(iframe);
    if (existing) return existing;
    const host = (iframe.ownerDocument?.defaultView ?? (globalThis as { window?: HostWindow }).window) as
      | HostWindow
      | undefined;
    if (!host) throw new TypeError("Transcodely player: needs a browser window");
    this.#iframe = iframe;
    this.#host = host;
    if (options.timeoutMs !== undefined) this.#timeoutMs = options.timeoutMs;
    registry.set(iframe, this);
    this.#docSrc = iframe.src;
    host.addEventListener("message", this.#onMessage as EventListener);
    iframe.addEventListener("load", this.#onLoad);
    // A src change resets at once, not at the new document's load: until then
    // the old document would still answer.
    const MO = host.MutationObserver ?? (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
    if (typeof MO === "function") {
      this.#observer = new MO(() => this.#checkSrc());
      this.#observer.observe(iframe, { attributes: true, attributeFilter: ["src"] });
    }
    this.#handshake();
  }

  /** The iframe this player drives. */
  get element(): HTMLIFrameElement {
    return this.#iframe;
  }

  // -- Wire

  #url(): URL | null {
    try {
      return new URL(this.#iframe.src, this.#iframe.ownerDocument?.baseURI);
    } catch {
      return null;
    }
  }

  /** The player page's origin, from the iframe's current src; null if not http(s). */
  #origin(): string | null {
    const url = this.#url();
    return url && (url.protocol === "https:" || url.protocol === "http:") ? url.origin : null;
  }

  /** The video id in the iframe's current src (`/v/{id}`), or null. */
  #expectedVideoId(): string | null {
    const m = /^\/v\/([A-Za-z0-9_-]+)\/?$/.exec(this.#url()?.pathname ?? "");
    return m ? m[1]! : null;
  }

  #checkSrc(): void {
    if (!this.#destroyed && this.#iframe.src !== this.#docSrc) this.#newDocument();
  }

  #post(message: PlayerCommand): void {
    this.#checkSrc();
    const origin = this.#origin();
    const target = this.#iframe.contentWindow;
    if (!origin || !target) return;
    try {
      target.postMessage(message, origin);
    } catch {
      /* the frame is gone or navigating: the call times out */
    }
  }

  /** A player already ready before this client attached says so in the reply. */
  #handshake(): void {
    if (!this.#destroyed) this.#post({ type: "transcodely:get-state" });
  }

  /**
   * The iframe has a new document: nothing known about the old one holds.
   * Calls still waiting are re-posted to the new one once it is ready, under
   * fresh request ids, so a late answer from the old document cannot settle
   * them. Their timeout keeps running from the original call.
   */
  #newDocument(): void {
    if (this.#destroyed) return;
    this.#docSrc = this.#iframe.src;
    this.#generation += 1;
    this.#awaiting = true;
    this.#readyThisGeneration = false;
    this.#ready = false;
    this.#duration = 0;
    this.#videoId = "";
    const waiting = [...this.#pending.values()];
    this.#pending.clear();
    for (const pending of waiting) {
      const id = this.#newId();
      this.#pending.set(id, pending);
      this.#queuePost(id, pending.command);
    }
    this.#handshake();
  }

  #newId(): string {
    sequence += 1;
    return `tx${sequence}_${Math.random().toString(36).slice(2, 10)}`;
  }

  #queuePost(id: string, command: PlayerCommand): void {
    const generation = this.#generation;
    this.#whenReady(() => {
      if (generation === this.#generation && this.#pending.has(id)) this.#post({ ...command, request_id: id });
    });
  }

  #receive(event: MessageEvent): void {
    if (this.#destroyed) return;
    this.#checkSrc();
    if (event.source === null || event.source !== this.#iframe.contentWindow) return;
    if (event.origin !== this.#origin()) return;
    const msg = event.data as Msg | null;
    if (typeof msg !== "object" || msg === null || typeof msg.type !== "string") return;
    // A lesson switch on the same origin: the old document can still speak
    // until the new one commits. Its messages name the old video.
    const expected = this.#expectedVideoId();
    if (expected !== null && typeof msg.videoId === "string" && msg.videoId !== expected) return;
    if (this.#awaiting) {
      // A first load that fails never gets to ready: its error, naming this
      // video, is passed on. Only the new document's ready ends the wait.
      const named = typeof msg.videoId === "string";
      const announces = msg.type === "transcodely:ready" && named;
      const replies = msg.type === "transcodely:state" && msg.ready === true && named && expected !== null;
      const failed = msg.type === "transcodely:error" && named && expected !== null;
      if (!announces && !replies && !failed) return;
      this.#awaiting = failed;
    }

    switch (msg.type) {
      case "transcodely:ready": {
        this.#videoId = typeof msg.videoId === "string" ? msg.videoId : this.#videoId;
        this.#duration = num(msg.duration);
        this.#becomeReady();
        this.#readyFor = this.#iframe.src;
        const captions = Array.isArray(msg.captions)
          ? (msg.captions as unknown[])
              .filter((c): c is PlayerCaption => typeof (c as PlayerCaption)?.language === "string")
              .map((c) => ({ language: c.language, label: typeof c.label === "string" ? c.label : c.language }))
          : undefined;
        this.#emit("ready", { videoId: this.#videoId, duration: this.#duration, ...(captions && { captions }) });
        break;
      }
      case "transcodely:state":
        this.#onState(msg);
        break;
      case "transcodely:ack":
        this.#settle(msg);
        break;
      case "transcodely:progress":
        this.#emit("progress", { seconds: num(msg.seconds), duration: num(msg.duration), percent: num(msg.percent) });
        break;
      case "transcodely:completed":
        this.#emit("completed", {
          percent: num(msg.percent),
          threshold: num(msg.threshold),
          previously: msg.previously === true,
        });
        break;
      case "transcodely:error":
        // The page announces ready again once a retry recovers.
        this.#ready = false;
        this.#emit("error", { code: msg.code === "expired" ? "expired" : "load_failed" });
        break;
    }
  }

  #onState(msg: Msg): void {
    if (typeof msg.videoId === "string") this.#videoId = msg.videoId;
    if (num(msg.duration) > 0) this.#duration = num(msg.duration);
    if (typeof msg.request_id === "string") this.#settle(msg);
    if (msg.ready === true && !this.#ready) {
      this.#becomeReady();
      if (this.#readyFor !== this.#iframe.src) {
        this.#readyFor = this.#iframe.src;
        this.#emit("ready", { videoId: this.#videoId, duration: this.#duration });
      }
    }
    const seconds = num(msg.currentTime);
    const duration = num(msg.duration);
    switch (msg.event) {
      case "play":
      case "pause":
      case "ended":
      case "seeked":
        this.#emit(msg.event, { seconds, duration, percent: num(msg.percentPlayed) });
        break;
      case "timeupdate":
        this.#emit("timeupdate", { seconds, duration, percent: duration > 0 ? Math.min(1, seconds / duration) : 0 });
        break;
    }
  }

  #settle(msg: Msg): void {
    const id = msg.request_id;
    const pending = typeof id === "string" ? this.#pending.get(id) : undefined;
    if (!pending) return;
    this.#pending.delete(id as string);
    clearTimeout(pending.timer);
    pending.onReply(msg);
  }

  #becomeReady(): void {
    this.#ready = true;
    this.#readyThisGeneration = true;
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const fn of waiters) fn();
  }

  #whenReady(fn: () => void): void {
    if (this.#ready) fn();
    else this.#waiters.push(fn);
  }

  #emit<K extends PlayerEventName>(name: K, data: PlayerEventMap[K]): void {
    for (const cb of [...(this.#listeners.get(name) ?? [])]) {
      try {
        (cb as (d: PlayerEventMap[K]) => void)(data);
      } catch (err) {
        // One callback throwing must not silence the others.
        setTimeout(() => {
          throw err;
        }, 0);
      }
    }
  }

  #request<T>(command: PlayerCommand, onReply: (msg: Msg, resolve: (v: T) => void, reject: (e: Error) => void) => void): Promise<T> {
    if (this.#destroyed) return Promise.reject(destroyed());
    this.#checkSrc();
    return new Promise<T>((resolve, reject) => {
      const id = this.#newId();
      const entry: Pending = {
        command,
        // Found by identity: a new document re-keys pending calls.
        timer: setTimeout(() => {
          for (const [key, value] of this.#pending) if (value === entry) this.#pending.delete(key);
          reject(fail("TimeoutError", `${command.type.slice(12)} timed out`));
        }, this.#timeoutMs),
        reject,
        onReply: (msg) => onReply(msg, resolve, reject),
      };
      this.#pending.set(id, entry);
      this.#queuePost(id, command);
    });
  }

  #action(command: PlayerCommand): Promise<void> {
    return this.#request<void>(command, (msg, resolve, reject) => {
      if (msg.ok === true) resolve();
      else if (msg.error === "play_rejected") reject(fail("PlayRejected", "the browser blocked playback (autoplay policy)"));
      else reject(fail("PlayerError", typeof msg.error === "string" ? msg.error : "command failed"));
    });
  }

  #read<T>(pick: (state: Msg) => T): Promise<T> {
    return this.#request<T>({ type: "transcodely:get-state" }, (msg, resolve) => resolve(pick(msg)));
  }

  // -- Public API

  /** Resolves once the player has loaded the video. */
  ready(): Promise<void> {
    if (this.#destroyed) return Promise.reject(destroyed());
    this.#checkSrc();
    return new Promise<void>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        done = true;
        reject(fail("TimeoutError", "ready timed out"));
      }, this.#timeoutMs);
      this.#whenReady(() => {
        if (done) return;
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** Rejects with `name: "PlayRejected"` when the browser blocks playback with sound. */
  play(): Promise<void> {
    return this.#action({ type: "transcodely:play" });
  }

  pause(): Promise<void> {
    return this.#action({ type: "transcodely:pause" });
  }

  /** The playhead position, in seconds. */
  getCurrentTime(): Promise<number> {
    return this.#read((s) => num(s.currentTime));
  }

  /** Seeks; resolves with the seconds actually set (clamped to the duration). */
  setCurrentTime(seconds: number): Promise<number> {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
      return Promise.reject(new RangeError("Transcodely player: seconds must be a number of seconds, 0 or more"));
    }
    return this.#action({ type: "transcodely:seek", seconds }).then(() =>
      this.#duration > 0 ? Math.min(seconds, this.#duration) : seconds,
    );
  }

  /** The same as {@link setCurrentTime}, under the name the element and the React handle use. */
  seek(seconds: number): Promise<number> {
    return this.setCurrentTime(seconds);
  }

  getDuration(): Promise<number> {
    return this.#read((s) => num(s.duration));
  }

  getPaused(): Promise<boolean> {
    return this.#read((s) => s.paused === true);
  }

  getEnded(): Promise<boolean> {
    return this.#read((s) => s.ended === true);
  }

  getMuted(): Promise<boolean> {
    return this.#read((s) => s.muted === true);
  }

  setMuted(muted: boolean): Promise<boolean> {
    const want = (muted as unknown) === true;
    return this.#action({ type: want ? "transcodely:mute" : "transcodely:unmute" }).then(() => want);
  }

  /** Share of the video actually played, 0 to 1. */
  getPercentPlayed(): Promise<number> {
    return this.#read((s) => num(s.percentPlayed));
  }

  getVideoId(): Promise<string> {
    return this.#read((s) => (typeof s.videoId === "string" ? s.videoId : this.#videoId));
  }

  /** Language of the showing caption track, or null when captions are off. */
  getCaptions(): Promise<string | null> {
    return this.#read((s) => (typeof s.captions === "string" ? s.captions : null));
  }

  /** Shows the caption track with that language code, or turns captions off with null. */
  setCaptions(language: string | null): Promise<void> {
    return this.#action({ type: "transcodely:captions", language: typeof language === "string" ? language : null });
  }

  /** Adds a listener; returns a function that removes it. */
  on<K extends PlayerEventName>(event: K, callback: (data: PlayerEventMap[K]) => void): () => void {
    if (typeof callback !== "function") throw new TypeError("Transcodely player: on() needs a callback function");
    let set = this.#listeners.get(event);
    if (!set) this.#listeners.set(event, (set = new Set()));
    set.add(callback as Listener);
    return () => this.off(event, callback);
  }

  /** Removes one callback, or every callback of the event when none is given. */
  off<K extends PlayerEventName>(event: K, callback?: (data: PlayerEventMap[K]) => void): void {
    if (callback === undefined) this.#listeners.delete(event);
    else this.#listeners.get(event)?.delete(callback as Listener);
  }

  /** Removes every listener and rejects calls still waiting. The iframe stays. */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#observer?.disconnect();
    this.#host.removeEventListener("message", this.#onMessage as EventListener);
    this.#iframe.removeEventListener("load", this.#onLoad);
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(destroyed());
    }
    this.#pending.clear();
    this.#waiters = [];
    this.#listeners.clear();
    registry.delete(this.#iframe);
  }
}
