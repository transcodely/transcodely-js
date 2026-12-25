// @vitest-environment happy-dom
/**
 * `<transcodely-player>` in happy-dom (a DOM in Node; never a browser). The
 * iframe never loads anything: page loading is off, and each iframe gets a
 * fake contentWindow that records what the element's player posts. The
 * player page is played by hand, as in client.test.ts.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { PLAYER_ELEMENT_TAG, register, type TranscodelyPlayerElement } from "../../src/player/index.js";
import { FakeFrameWindow, PLAY, fixtures } from "./fakes.js";

beforeAll(() => {
  (window as unknown as { happyDOM: { settings: { disableIframePageLoading: boolean } } }).happyDOM.settings.disableIframePageLoading = true;
  register();
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const settle = () => new Promise((r) => setTimeout(r, 0));

function iframeOf(el: HTMLElement): HTMLIFrameElement {
  return el.shadowRoot!.querySelector("iframe")!;
}

/** Puts the element in the page and gives its iframe a fake window. */
async function mount(attrs: Record<string, string>, tag = PLAYER_ELEMENT_TAG) {
  const el = document.createElement(tag) as TranscodelyPlayerElement;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  const frame = new FakeFrameWindow();
  Object.defineProperty(iframeOf(el), "contentWindow", { value: frame, configurable: true });
  await settle();
  return { el, frame, iframe: iframeOf(el) };
}

function fromPage(frame: FakeFrameWindow, data: unknown): void {
  window.dispatchEvent(Object.assign(new Event("message"), { data, source: frame, origin: PLAY }));
}

describe("<transcodely-player>", () => {
  it("maps its attributes to the player page URL", async () => {
    const { iframe } = await mount({
      "video-id": "vid_a",
      token: "ptk_x",
      autoplay: "",
      muted: "",
      loop: "",
      start: "30",
      "complete-at": "0.8",
    });
    expect(iframe.src).toBe(
      "https://play.transcodely.com/v/vid_a?token=ptk_x&t=30&autoplay=1&muted=1&loop=1&complete_at=0.8",
    );
    expect(iframe.getAttribute("allow")).toBe("autoplay; fullscreen; picture-in-picture");
    expect(iframe.title).toBe("Video player");
  });

  it("takes a full src, and boolean attributes set to false are off", async () => {
    const { iframe } = await mount({ src: "https://play.transcodely.com/v/vid_a", autoplay: "false", title: "Lesson 1" });
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_a");
    expect(iframe.title).toBe("Lesson 1");
  });

  it("loads nothing without a video", async () => {
    const { iframe } = await mount({});
    expect(iframe.getAttribute("src")).toBeNull();
  });

  it("reloads once when several attributes change together", async () => {
    const { el, iframe } = await mount({ "video-id": "vid_a" });
    const seen: string[] = [];
    new MutationObserver(() => seen.push(iframe.src)).observe(iframe, { attributes: true, attributeFilter: ["src"] });
    el.setAttribute("video-id", "vid_b");
    el.setAttribute("token", "ptk_b");
    el.setAttribute("start", "5");
    await settle();
    expect(seen).toEqual(["https://play.transcodely.com/v/vid_b?token=ptk_b&t=5"]);
  });

  it("re-dispatches the player's events as DOM events with the payload in detail", async () => {
    const { el, frame } = await mount({ "video-id": fixtures.events.ready.videoId });
    const got: [string, unknown][] = [];
    for (const name of ["ready", "play", "progress", "completed", "error"] as const) {
      el.addEventListener(name, (e) => got.push([e.type, e.detail]));
    }
    fromPage(frame, fixtures.events.ready);
    fromPage(frame, fixtures.events.state);
    fromPage(frame, fixtures.events.progress);
    fromPage(frame, fixtures.events.completed);
    fromPage(frame, fixtures.events.errorLoad);
    expect(got).toEqual([
      ["ready", { videoId: "vid_a1b2c3d4e5f6g7", duration: 613, captions: fixtures.events.ready.captions }],
      ["play", { seconds: 12.5, duration: 613, percent: 0.02 }],
      ["progress", { seconds: 412.5, duration: 613, percent: 0.66 }],
      ["completed", { percent: 0.91, threshold: 0.9, previously: false }],
      ["error", { code: "load_failed" }],
    ]);
  });

  it("forwards its methods to the player", async () => {
    const { el, frame } = await mount({ "video-id": fixtures.events.ready.videoId });
    fromPage(frame, fixtures.events.ready);
    const seek = el.seek(42);
    const sent = frame.last("transcodely:seek")!;
    expect(sent).toMatchObject(fixtures.commands.seek);
    fromPage(frame, { ...fixtures.events.ackOk, request_id: sent.request_id });
    await expect(seek).resolves.toBe(42);
    expect(el.player).not.toBeNull();
  });

  it("fetches its token from token-url, and a fresh one when the token expires", async () => {
    let n = 0;
    const fetch = vi.fn(async () => Response.json({ token: `ptk_${++n}` }));
    vi.stubGlobal("fetch", fetch);
    const { el, frame, iframe } = await mount({ "video-id": "vid_a", "token-url": "/api/token" });
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_a?token=ptk_1");
    const ready = { ...fixtures.events.ready, videoId: "vid_a" };
    fromPage(frame, ready);
    fromPage(frame, { ...fixtures.events.progress, videoId: "vid_a", seconds: 61.4 });
    const errors: unknown[] = [];
    el.addEventListener("error", (e) => errors.push(e.detail));
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_a" });
    await settle();
    expect(errors).toEqual([{ code: "expired" }]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_a?token=ptk_2&t=61");
    // A second expiry before the reload became ready does not loop.
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_a" });
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("a token that expired before the first load is fetched again", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ token: `ptk_${++n}` })));
    const { frame, iframe } = await mount({ "video-id": "vid_a", "token-url": "/api/token" });
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_a" });
    await settle();
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_a?token=ptk_2");
  });

  it("after a change of video, a refresh does not start at the previous video's position", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ token: `ptk_${++n}` })));
    const { el, frame, iframe } = await mount({ "video-id": "vid_a", "token-url": "/api/token" });
    fromPage(frame, { ...fixtures.events.ready, videoId: "vid_a" });
    fromPage(frame, { ...fixtures.events.progress, videoId: "vid_a", seconds: 61.4 });
    el.setAttribute("video-id", "vid_b");
    // Still vid_a's page: its position is not vid_b's, though vid_b was asked for.
    fromPage(frame, { ...fixtures.events.progress, videoId: "vid_a", seconds: 62 });
    await settle();
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_b?token=ptk_2");
    fromPage(frame, { ...fixtures.events.ready, videoId: "vid_b" });
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_b" });
    await settle();
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_b?token=ptk_3");
  });

  it("reports a refresh whose token fetch failed, and tries again on the next expiry", async () => {
    const answers = [Response.json({ token: "ptk_1" }), new Response("", { status: 503 }), Response.json({ token: "ptk_2" })];
    vi.stubGlobal("fetch", vi.fn(async () => answers.shift()!));
    const { el, frame, iframe } = await mount({ "video-id": "vid_a", "token-url": "/api/token" });
    fromPage(frame, { ...fixtures.events.ready, videoId: "vid_a" });
    const errors: { code: string; cause?: unknown }[] = [];
    el.addEventListener("error", (e) => errors.push(e.detail));
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_a" });
    await settle();
    expect(errors.map((e) => e.code)).toEqual(["expired", "load_failed"]);
    expect(String(errors[1]!.cause)).toMatch(/503/);
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_a" });
    await settle();
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_a?token=ptk_2");
  });

  it("does not reload on expiry when it has no way to get a token", async () => {
    const { frame, iframe } = await mount({ "video-id": "vid_a", token: "ptk_static" });
    fromPage(frame, { ...fixtures.events.errorExpired, videoId: "vid_a" });
    await settle();
    expect(iframe.src).toBe("https://play.transcodely.com/v/vid_a?token=ptk_static");
  });

  it("reports a failed token fetch as an error event", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    const el = document.createElement(PLAYER_ELEMENT_TAG);
    const errors: { code: string; cause?: unknown }[] = [];
    el.addEventListener("error", (e) => errors.push(e.detail));
    el.setAttribute("video-id", "vid_a");
    el.setAttribute("token-url", "/api/token");
    document.body.appendChild(el);
    await settle();
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe("load_failed");
    expect(String(errors[0]!.cause)).toMatch(/401/);
  });

  it("takes a getToken property set before the element was defined", async () => {
    const tag = "tx-late-player";
    const el = document.createElement(tag) as TranscodelyPlayerElement;
    el.getToken = async () => "ptk_early";
    el.setAttribute("video-id", "vid_a");
    document.body.appendChild(el);
    register(tag);
    await settle();
    expect(iframeOf(el).src).toBe("https://play.transcodely.com/v/vid_a?token=ptk_early");
  });

  it("tears down on removal and stops dispatching", async () => {
    const { el, frame } = await mount({ "video-id": fixtures.events.ready.videoId });
    const ready = vi.fn();
    el.addEventListener("ready", ready);
    el.remove();
    expect(el.player).toBeNull();
    expect(el.shadowRoot!.querySelector("iframe")).toBeNull();
    fromPage(frame, fixtures.events.ready);
    expect(ready).not.toHaveBeenCalled();
    await expect(el.play()).rejects.toThrow(/not in a document/);
  });

  it("loads nothing from a javascript: src and reports an error", async () => {
    const el = document.createElement(PLAYER_ELEMENT_TAG);
    const errors: { code: string; cause?: unknown }[] = [];
    el.addEventListener("error", (e) => errors.push(e.detail));
    el.setAttribute("src", "javascript:alert(document.domain)//");
    document.body.appendChild(el);
    await settle();
    expect(iframeOf(el).getAttribute("src")).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe("load_failed");
    expect(errors[0]!.cause).toBeInstanceOf(TypeError);
  });

  it("does not send its token to a foreign src host", async () => {
    const { iframe } = await mount({ src: "https://evil.example/v/vid_a", token: "ptk_secret" });
    expect(iframe.getAttribute("src")).toBeNull();
  });

  it("sends its token to a player origin set explicitly", async () => {
    const { iframe } = await mount({ "video-id": "vid_a", origin: "https://player.example.com", token: "ptk_x" });
    expect(iframe.src).toBe("https://player.example.com/v/vid_a?token=ptk_x");
  });

  it("works again after being removed and re-added", async () => {
    const { el } = await mount({ "video-id": fixtures.events.ready.videoId });
    el.remove();
    document.body.appendChild(el);
    const frame = new FakeFrameWindow();
    Object.defineProperty(iframeOf(el), "contentWindow", { value: frame, configurable: true });
    await settle();
    expect(el.shadowRoot!.querySelectorAll("iframe")).toHaveLength(1);
    expect(iframeOf(el).src).toBe(`https://play.transcodely.com/v/${fixtures.events.ready.videoId}`);
    const ready = vi.fn();
    el.addEventListener("ready", ready);
    fromPage(frame, fixtures.events.ready);
    expect(ready).toHaveBeenCalledTimes(1);
    const seek = el.seek(5);
    fromPage(frame, { ...fixtures.events.ackOk, request_id: frame.last("transcodely:seek")!.request_id });
    await expect(seek).resolves.toBe(5);
  });

  it("register is idempotent", () => {
    expect(register()).toBe(customElements.get(PLAYER_ELEMENT_TAG));
  });
});
