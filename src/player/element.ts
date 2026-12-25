/**
 * `<transcodely-player>`: the hosted player as a custom element, for plain
 * HTML and for any framework that renders custom elements (Vue, Svelte,
 * Angular, Solid). It creates the iframe, attaches a {@link Player} to it, and
 * re-dispatches the player's events as DOM `CustomEvent`s (`ready`, `play`,
 * `pause`, `ended`, `seeked`, `timeupdate`, `progress`, `completed`, `error`),
 * the payload in `event.detail`.
 *
 * The class is built and defined only when `register()` runs, so importing
 * this module on a server (where there is no `HTMLElement`) does nothing.
 *
 * Trust: the `origin` attribute is as sensitive as `token-url`. `token-url` is
 * fetched with the page's cookies, and the token it returns is sent to the
 * player at `origin`, so whoever can set either attribute can receive a
 * viewer's playback token. Set both from your own templates or code, never
 * from URL parameters or other page input.
 */

import { Player } from "./client.js";
import { PLAYER_EVENTS, type PlayerEventMap, type PlayerEventName } from "./protocol.js";
import { refreshOnExpiry, resolvePlayerSrc, type PlayerSourceOptions } from "./source.js";

/** The tag `register()` defines unless given another. */
export const PLAYER_ELEMENT_TAG = "transcodely-player";

/** Attributes that change what the iframe loads. */
const SOURCE_ATTRIBUTES = [
  "video-id",
  "src",
  "token",
  "token-url",
  "autoplay",
  "muted",
  "loop",
  "start",
  "complete-at",
  "origin",
] as const;

export type TranscodelyPlayerEventMap = {
  [K in PlayerEventName]: CustomEvent<PlayerEventMap[K]>;
};

/** The element's own API, beside HTMLElement's. */
export interface TranscodelyPlayerElement extends HTMLElement {
  /** The client for the current iframe; null while the element is not in a document. */
  readonly player: Player | null;
  /** Returns a fresh playback token; wins over the `token-url` and `token` attributes. Set as a property. */
  getToken: (() => string | Promise<string>) | undefined;
  /** Resolves once the player has loaded the video. */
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
  addEventListener<K extends keyof TranscodelyPlayerEventMap>(
    type: K,
    listener: (this: TranscodelyPlayerElement, ev: TranscodelyPlayerEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
  removeEventListener<K extends keyof TranscodelyPlayerEventMap>(
    type: K,
    listener: (this: TranscodelyPlayerElement, ev: TranscodelyPlayerEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void;
}

declare global {
  interface HTMLElementTagNameMap {
    "transcodely-player": TranscodelyPlayerElement;
  }
}

const flag = (el: HTMLElement, name: string): boolean => {
  const v = el.getAttribute(name);
  return v !== null && v !== "false" && v !== "0";
};

const number = (el: HTMLElement, name: string): number | undefined => {
  const v = el.getAttribute(name);
  if (v === null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** What the element's attributes ask the player URL for. */
export function elementSourceOptions(el: HTMLElement & { getToken?: () => string | Promise<string> }): PlayerSourceOptions {
  const opt = (name: string) => el.getAttribute(name) ?? undefined;
  return {
    videoId: opt("video-id"),
    src: opt("src"),
    token: opt("token"),
    tokenUrl: opt("token-url"),
    getToken: el.getToken,
    autoplay: flag(el, "autoplay"),
    muted: flag(el, "muted"),
    loop: flag(el, "loop"),
    start: number(el, "start"),
    completeAt: number(el, "complete-at"),
    origin: opt("origin"),
  };
}

function build(Base: typeof HTMLElement): new () => TranscodelyPlayerElement {
  class Element extends Base {
    static observedAttributes = [...SOURCE_ATTRIBUTES, "title"];

    #iframe: HTMLIFrameElement | null = null;
    #player: Player | null = null;
    #stop: (() => void)[] = [];
    #loadSeq = 0;
    #scheduled = false;
    #getToken: (() => string | Promise<string>) | undefined;

    get player(): Player | null {
      return this.#player;
    }

    get getToken() {
      return this.#getToken;
    }

    set getToken(fn: (() => string | Promise<string>) | undefined) {
      this.#getToken = fn;
      if (this.#iframe) this.#scheduleLoad();
    }

    connectedCallback(): void {
      if (this.#iframe) return;
      // A framework may have set `getToken` before the element was defined:
      // that own property hides the accessor until it is moved onto it.
      if (Object.prototype.hasOwnProperty.call(this, "getToken")) {
        const fn = (this as { getToken?: () => string | Promise<string> }).getToken;
        delete (this as { getToken?: unknown }).getToken;
        this.#getToken = fn;
      }
      const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
      root.innerHTML =
        "<style>:host{display:block}iframe{display:block;width:100%;aspect-ratio:16/9;border:0}</style>";
      const iframe = this.ownerDocument.createElement("iframe");
      iframe.setAttribute("allow", "autoplay; fullscreen; picture-in-picture");
      iframe.setAttribute("allowfullscreen", "");
      iframe.title = this.getAttribute("title") ?? "Video player";
      root.appendChild(iframe);
      this.#iframe = iframe;
      const player = new Player(iframe);
      this.#player = player;
      for (const name of PLAYER_EVENTS) {
        this.#stop.push(
          player.on(name, (detail) => {
            this.dispatchEvent(new CustomEvent(name, { detail }));
          }),
        );
      }
      this.#stop.push(
        refreshOnExpiry(
          player,
          () => elementSourceOptions(this),
          (src) => this.#setSrc(src),
          (cause) => this.#fail(cause),
        ),
      );
      this.#load();
    }

    disconnectedCallback(): void {
      for (const stop of this.#stop) stop();
      this.#stop = [];
      this.#player?.destroy();
      this.#player = null;
      this.#iframe?.remove();
      this.#iframe = null;
      this.#loadSeq += 1;
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
      if (!this.#iframe || previous === value) return;
      if (name === "title") this.#iframe.title = value ?? "Video player";
      else this.#scheduleLoad();
    }

    /** Several attributes set in one go load the iframe once. */
    #scheduleLoad(): void {
      if (this.#scheduled) return;
      this.#scheduled = true;
      queueMicrotask(() => {
        this.#scheduled = false;
        if (this.#iframe) this.#load();
      });
    }

    #load(): void {
      const seq = ++this.#loadSeq;
      const options = elementSourceOptions(this);
      if (!options.videoId && !options.src) return;
      resolvePlayerSrc(options).then(
        (src) => {
          if (seq === this.#loadSeq) this.#setSrc(src);
        },
        (err: unknown) => {
          if (seq === this.#loadSeq) this.#fail(err);
        },
      );
    }

    /** The page could not be loaded at all, so the player itself cannot say so. */
    #fail(cause: unknown): void {
      this.dispatchEvent(new CustomEvent("error", { detail: { code: "load_failed", cause } }));
    }

    #setSrc(src: string): void {
      if (this.#iframe && this.#iframe.getAttribute("src") !== src) this.#iframe.src = src;
    }

    #call<T>(fn: (p: Player) => Promise<T>): Promise<T> {
      return this.#player ? fn(this.#player) : Promise.reject(new Error("Transcodely player: the element is not in a document"));
    }

    ready() {
      return this.#call((p) => p.ready());
    }
    play() {
      return this.#call((p) => p.play());
    }
    pause() {
      return this.#call((p) => p.pause());
    }
    seek(seconds: number) {
      return this.#call((p) => p.setCurrentTime(seconds));
    }
    getCurrentTime() {
      return this.#call((p) => p.getCurrentTime());
    }
    getDuration() {
      return this.#call((p) => p.getDuration());
    }
    getPaused() {
      return this.#call((p) => p.getPaused());
    }
    getEnded() {
      return this.#call((p) => p.getEnded());
    }
    getMuted() {
      return this.#call((p) => p.getMuted());
    }
    setMuted(muted: boolean) {
      return this.#call((p) => p.setMuted(muted));
    }
    getPercentPlayed() {
      return this.#call((p) => p.getPercentPlayed());
    }
    getVideoId() {
      return this.#call((p) => p.getVideoId());
    }
    getCaptions() {
      return this.#call((p) => p.getCaptions());
    }
    setCaptions(language: string | null) {
      return this.#call((p) => p.setCaptions(language));
    }
  }
  return Element as unknown as new () => TranscodelyPlayerElement;
}

/**
 * Defines `<transcodely-player>` (or `tagName`) and returns its class. Safe
 * to call more than once and on a server: returns the class already defined
 * under that name, or undefined where there are no custom elements.
 */
export function register(tagName: string = PLAYER_ELEMENT_TAG): (new () => TranscodelyPlayerElement) | undefined {
  const registry = (globalThis as { customElements?: CustomElementRegistry }).customElements;
  const Base = (globalThis as { HTMLElement?: typeof HTMLElement }).HTMLElement;
  if (!registry || !Base) return undefined;
  const existing = registry.get(tagName) as (new () => TranscodelyPlayerElement) | undefined;
  if (existing) return existing;
  const ctor = build(Base);
  registry.define(tagName, ctor);
  return ctor;
}
