import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CALL_TIMEOUT_MS, Player, TranscodelyPlayerError } from "../../src/player/index.js";
import { FakeHost, FakeIframe, PLAY, SRC, VIDEO, asIframe, fixtures, flush, fromPage, ready, reply } from "./fakes.js";

let host: FakeHost;
beforeEach(() => {
  host = new FakeHost();
});
afterEach(() => {
  vi.useRealTimers();
});

const frameAt = (src = SRC) => new FakeIframe(src, host);

describe("Player over a fake iframe", () => {
  it("handshakes with get-state, posting only to the origin of the iframe src", () => {
    const frame = frameAt();
    new Player(asIframe(frame));
    expect(frame.frame.posted).toEqual([{ message: fixtures.commands.getState, targetOrigin: PLAY }]);
  });

  it("returns the same instance for the same iframe", () => {
    const frame = frameAt();
    expect(new Player(asIframe(frame))).toBe(new Player(asIframe(frame)));
  });

  it("rejects anything that is not an iframe", () => {
    expect(() => new Player({ tagName: "DIV" } as unknown as HTMLIFrameElement)).toThrow(TypeError);
  });

  it("waits for ready, then resolves a read from the reply that echoes its request_id", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const time = p.getCurrentTime();
    expect(frame.frame.last("transcodely:get-state")?.request_id).toBeUndefined();
    ready(host, frame);
    const req = frame.frame.last("transcodely:get-state");
    expect(req?.request_id).toMatch(/^.{1,64}$/);
    const { event: _cause, ...state } = fixtures.events.state;
    reply(host, frame, "transcodely:get-state", state);
    await expect(time).resolves.toBe(12.5);
  });

  it("maps every documented state field to its getter", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const { event: _cause, ...state } = fixtures.events.state;
    const reads = [
      [p.getCurrentTime(), 12.5],
      [p.getDuration(), 613],
      [p.getPaused(), false],
      [p.getEnded(), false],
      [p.getMuted(), true],
      [p.getPercentPlayed(), 0.02],
      [p.getVideoId(), VIDEO],
      [p.getCaptions(), "en"],
    ] as const;
    for (const { message } of frame.frame.posted.filter((m) => m.message.request_id)) {
      fromPage(host, frame, { ...state, request_id: message.request_id });
    }
    for (const [promise, want] of reads) await expect(promise).resolves.toBe(want);
  });

  it("finds a player that was ready before it attached, without its caption list", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const onReady = vi.fn();
    p.on("ready", onReady);
    const { event: _cause, ...state } = fixtures.events.state;
    fromPage(host, frame, state);
    await expect(p.ready()).resolves.toBeUndefined();
    expect(onReady).toHaveBeenCalledWith({ videoId: VIDEO, duration: 613 });
  });

  it("passes the caption list of an announced ready", () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const onReady = vi.fn();
    p.on("ready", onReady);
    ready(host, frame);
    expect(onReady).toHaveBeenCalledWith({ videoId: VIDEO, duration: 613, captions: fixtures.events.ready.captions });
  });

  it("sends each command in its documented shape", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const calls: [Promise<unknown>, Record<string, unknown>][] = [
      [p.setCurrentTime(42), fixtures.commands.seek],
      [p.play(), fixtures.commands.play],
      [p.pause(), fixtures.commands.pause],
      [p.setMuted(true), fixtures.commands.mute],
      [p.setMuted(false), fixtures.commands.unmute],
      [p.setCaptions("en"), fixtures.commands.captions],
      [p.setCaptions(null), fixtures.commands.captionsOff],
    ];
    const posted = frame.frame.posted.filter((m) => m.message.request_id).map((m) => m.message);
    expect(posted.map(({ request_id: _id, ...m }) => m)).toEqual(calls.map(([, want]) => want));
    for (const m of frame.frame.posted.filter((x) => x.message.request_id)) {
      expect(m.targetOrigin).toBe(PLAY);
      fromPage(host, frame, { ...fixtures.events.ackOk, request_id: m.message.request_id });
    }
    const results = await Promise.all(calls.map(([c]) => c));
    expect(results).toEqual([42, undefined, undefined, true, false, undefined, undefined]);
  });

  it("seek is setCurrentTime under the name the element and the React handle use", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const seek = p.seek(42);
    expect(frame.frame.last("transcodely:seek")).toMatchObject(fixtures.commands.seek);
    reply(host, frame, "transcodely:seek", fixtures.events.ackOk);
    await expect(seek).resolves.toBe(42);
  });

  it("a second constructor call returns the first instance and ignores its options", async () => {
    vi.useFakeTimers();
    const frame = frameAt();
    const first = new Player(asIframe(frame), { timeoutMs: 50 });
    const second = new Player(asIframe(frame), { timeoutMs: 60_000 });
    expect(second).toBe(first);
    const waiting = expect(second.ready()).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(50);
    await waiting;
  });

  it("clamps the seek result to the duration", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const seek = p.setCurrentTime(10_000);
    reply(host, frame, "transcodely:seek", fixtures.events.ackOk);
    await expect(seek).resolves.toBe(613);
    await expect(p.setCurrentTime(-1)).rejects.toThrow(RangeError);
  });

  it("rejects play with PlayRejected when the browser refused it", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const play = p.play();
    reply(host, frame, "transcodely:play", fixtures.events.ackPlayRejected);
    await expect(play).rejects.toMatchObject({ name: "PlayRejected" });
    await expect(play).rejects.toBeInstanceOf(TranscodelyPlayerError);
  });

  it("times out every call, the wait for ready included", async () => {
    vi.useFakeTimers();
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const call = p.getDuration();
    const waiting = p.ready();
    const failed = Promise.all([
      expect(call).rejects.toMatchObject({ name: "TimeoutError" }),
      expect(waiting).rejects.toMatchObject({ name: "TimeoutError" }),
    ]);
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS);
    await failed;
    // Never posted after the timeout, even once ready.
    ready(host, frame);
    expect(frame.frame.posted.filter((m) => m.message.request_id)).toEqual([]);
  });

  it("honours a custom timeout", async () => {
    vi.useFakeTimers();
    const frame = frameAt();
    const p = new Player(asIframe(frame), { timeoutMs: 50 });
    const waiting = expect(p.ready()).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(50);
    await waiting;
  });

  it("maps the page's stream to typed events", () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const seen: [string, unknown][] = [];
    for (const name of ["play", "pause", "ended", "seeked", "timeupdate", "progress", "completed", "error"] as const) {
      p.on(name, (data) => seen.push([name, data]));
    }
    const { state, stateTimeupdate, progress, completed, errorExpired, errorLoad } = fixtures.events;
    fromPage(host, frame, state);
    fromPage(host, frame, { ...state, event: "pause" });
    fromPage(host, frame, { ...state, event: "seeked" });
    fromPage(host, frame, { ...state, event: "ended" });
    fromPage(host, frame, { ...state, event: "volumechange" });
    fromPage(host, frame, stateTimeupdate);
    fromPage(host, frame, progress);
    fromPage(host, frame, completed);
    fromPage(host, frame, errorExpired);
    fromPage(host, frame, errorLoad);
    const at = { seconds: 12.5, duration: 613, percent: 0.02 };
    expect(seen).toEqual([
      ["play", at],
      ["pause", at],
      ["seeked", at],
      ["ended", at],
      ["timeupdate", { seconds: 306.5, duration: 613, percent: 0.5 }],
      ["progress", { seconds: 412.5, duration: 613, percent: 0.66 }],
      ["completed", { percent: 0.91, threshold: 0.9, previously: false }],
      ["error", { code: "expired" }],
      ["error", { code: "load_failed" }],
    ]);
  });

  it("keeps two players on one page independent", async () => {
    const a = frameAt();
    const b = frameAt("https://play.transcodely.com/v/vid_b");
    const pa = new Player(asIframe(a));
    const pb = new Player(asIframe(b));
    const onA = vi.fn();
    const onB = vi.fn();
    pa.on("progress", onA);
    pb.on("progress", onB);
    ready(host, a);
    ready(host, b, "vid_b");
    fromPage(host, a, fixtures.events.progress);
    expect(onA).toHaveBeenCalledTimes(1);
    expect(onB).not.toHaveBeenCalled();
    const ta = pa.getCurrentTime();
    const tb = pb.getCurrentTime();
    // B answers A's request id: A must not take it.
    fromPage(host, b, { ...fixtures.events.state, videoId: "vid_b", currentTime: 99, request_id: a.frame.last()?.request_id });
    reply(host, a, "transcodely:get-state", { ...fixtures.events.state, currentTime: 1 });
    reply(host, b, "transcodely:get-state", { ...fixtures.events.state, videoId: "vid_b", currentTime: 2 });
    await expect(ta).resolves.toBe(1);
    await expect(tb).resolves.toBe(2);
  });

  it("ignores a foreign origin and a foreign source, even when the message is well formed", () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const onReady = vi.fn();
    p.on("ready", onReady);
    fromPage(host, frame, fixtures.events.ready, "https://evil.example");
    fromPage(host, { contentWindow: {} }, fixtures.events.ready);
    fromPage(host, { contentWindow: null }, fixtures.events.ready);
    expect(onReady).not.toHaveBeenCalled();
    fromPage(host, frame, fixtures.events.ready);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("ignores junk", () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const any = vi.fn();
    for (const name of ["ready", "error", "progress"] as const) p.on(name, any);
    for (const data of [null, "transcodely:ready", 42, {}, { type: 1 }, { type: "transcodely:unknown" }]) {
      fromPage(host, frame, data);
    }
    expect(any).not.toHaveBeenCalled();
  });

  it("off removes one callback, or all of an event; on returns an unsubscribe", () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const a = vi.fn();
    const b = vi.fn();
    const c = vi.fn();
    p.on("progress", a);
    const offB = p.on("progress", b);
    p.on("completed", c);
    offB();
    fromPage(host, frame, fixtures.events.progress);
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 0]);
    p.off("progress", a);
    fromPage(host, frame, fixtures.events.progress);
    expect(a).toHaveBeenCalledTimes(1);
    p.off("completed");
    fromPage(host, frame, fixtures.events.completed);
    expect(c).not.toHaveBeenCalled();
  });

  it("a callback that throws does not silence the others", () => {
    vi.useFakeTimers();
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    const after = vi.fn();
    p.on("ready", () => {
      throw new Error("site bug");
    });
    p.on("ready", after);
    ready(host, frame);
    expect(after).toHaveBeenCalled();
    expect(() => vi.runAllTimers()).toThrow("site bug");
  });

  it("a src change resets ready; pending calls go to the new document only", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    frame.src = "https://play.transcodely.com/v/vid_next";
    const time = p.getCurrentTime();
    // The old document still talks: neither its ready nor its replies count.
    ready(host, frame);
    fromPage(host, frame, { ...fixtures.events.state, currentTime: 5, request_id: frame.frame.last()?.request_id });
    ready(host, frame, "vid_next");
    reply(host, frame, "transcodely:get-state", { ...fixtures.events.state, videoId: "vid_next", currentTime: 7 });
    await expect(time).resolves.toBe(7);
  });

  it("reports a video that fails on its first load, before it was ever ready", () => {
    const frame = frameAt("");
    const p = new Player(asIframe(frame));
    const errors: unknown[] = [];
    const onReady = vi.fn();
    p.on("error", (e) => errors.push(e));
    p.on("ready", onReady);
    frame.src = SRC;
    fromPage(host, frame, fixtures.events.errorLoad);
    expect(errors).toEqual([{ code: "load_failed" }]);
    // It still waits for ready, which a retry on the page can bring.
    ready(host, frame);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("while a document loads, ignores the error of another video and one that names none", () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    ready(host, frame);
    const onError = vi.fn();
    p.on("error", onError);
    frame.src = "https://play.transcodely.com/v/vid_next";
    fromPage(host, frame, fixtures.events.errorLoad);
    fromPage(host, frame, { type: "transcodely:error", code: "load_failed" });
    expect(onError).not.toHaveBeenCalled();
  });

  it("destroy removes its listeners and rejects waiting calls", async () => {
    const frame = frameAt();
    const p = new Player(asIframe(frame));
    expect(host.listeners).toBe(1);
    const call = p.getDuration();
    const onReady = vi.fn();
    p.on("ready", onReady);
    p.destroy();
    expect(host.listeners).toBe(0);
    await expect(call).rejects.toMatchObject({ name: "DestroyedError" });
    await expect(p.play()).rejects.toMatchObject({ name: "DestroyedError" });
    ready(host, frame);
    expect(onReady).not.toHaveBeenCalled();
    // A new client can attach to the same iframe afterwards.
    expect(new Player(asIframe(frame))).not.toBe(p);
    await flush();
  });
});
