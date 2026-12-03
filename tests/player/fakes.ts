/**
 * A fake embedding page for the player client: the host window is an
 * EventTarget that receives `message` events, and each iframe has its own fake
 * contentWindow recording what the client posts to it. The player page's side
 * is played by hand, so what is tested is the wire contract. No DOM, no
 * browser.
 */

import fixtures from "./fixtures/messages.json";

export const PLAY = fixtures.origin;
export const SRC = fixtures.src;
export const VIDEO = fixtures.events.ready.videoId;
export { fixtures };

export interface Posted {
  message: Record<string, unknown>;
  targetOrigin: string;
}

export class FakeFrameWindow {
  posted: Posted[] = [];
  postMessage(message: unknown, targetOrigin: string): void {
    this.posted.push({ message: structuredClone(message) as Record<string, unknown>, targetOrigin });
  }
  last(type?: string): Record<string, unknown> | undefined {
    const list = type ? this.posted.filter((p) => p.message.type === type) : this.posted;
    return list.at(-1)?.message;
  }
}

export class FakeHost extends EventTarget {
  listeners = 0;
  override addEventListener(...args: Parameters<EventTarget["addEventListener"]>): void {
    if (args[0] === "message") this.listeners += 1;
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>): void {
    if (args[0] === "message") this.listeners -= 1;
    super.removeEventListener(...args);
  }
}

export class FakeIframe extends EventTarget {
  tagName = "IFRAME";
  contentWindow: FakeFrameWindow | null = new FakeFrameWindow();
  ownerDocument: { defaultView: FakeHost; baseURI: string };
  constructor(
    public src: string,
    host: FakeHost,
  ) {
    super();
    this.ownerDocument = { defaultView: host, baseURI: "https://customer.example/lesson/1" };
  }
  get frame(): FakeFrameWindow {
    return this.contentWindow!;
  }
}

export const asIframe = (f: FakeIframe): HTMLIFrameElement => f as unknown as HTMLIFrameElement;

/** The player page posting to the embedding window, as `frame`, from `origin`. */
export function fromPage(host: EventTarget, frame: { contentWindow: unknown }, data: unknown, origin = PLAY): void {
  host.dispatchEvent(Object.assign(new Event("message"), { data, source: frame.contentWindow, origin }));
}

export function ready(host: EventTarget, frame: FakeIframe, videoId = VIDEO): void {
  fromPage(host, frame, { ...fixtures.events.ready, videoId });
}

/** Answers the last request of `type` the client posted, echoing its request_id. */
export function reply(host: EventTarget, frame: FakeIframe, type: string, data: Record<string, unknown>): void {
  const request = frame.frame.last(type);
  fromPage(host, frame, { ...data, request_id: request?.request_id });
}

export const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
