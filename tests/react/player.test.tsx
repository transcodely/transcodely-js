/**
 * <TranscodelyPlayer> and useTranscodelyPlayer in happy-dom, against React 18
 * and 19. The iframe never loads (tests/react/setup.ts); each one gets a fake
 * contentWindow recording what the player client posts, and the player page
 * is played by hand with the documented messages.
 */
import { StrictMode, createRef, useRef } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  TranscodelyPlayer,
  useTranscodelyPlayer,
  type TranscodelyPlayerHandle,
} from "../../src/react/index.js";
import fixtures from "../player/fixtures/messages.json";
import { cleanup, render, waitFor } from "./harness.js";

const PLAY = fixtures.origin;
const VID = fixtures.events.ready.videoId;

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

class FakeFrame {
  posted: Record<string, unknown>[] = [];
  postMessage(message: unknown, targetOrigin: string) {
    if (targetOrigin !== PLAY) throw new Error(`posted to ${targetOrigin}`);
    this.posted.push(structuredClone(message) as Record<string, unknown>);
  }
  last(type: string) {
    return this.posted.filter((m) => m.type === type).at(-1);
  }
}

function fake(iframe: HTMLIFrameElement | null): FakeFrame {
  const frame = new FakeFrame();
  Object.defineProperty(iframe!, "contentWindow", { value: frame, configurable: true });
  return frame;
}

function fromPage(frame: FakeFrame, data: unknown) {
  act(() => {
    window.dispatchEvent(Object.assign(new Event("message"), { data, source: frame, origin: PLAY }));
  });
}

describe("<TranscodelyPlayer>", () => {
  it("renders the player page iframe from its props", async () => {
    const view = await render(
      <TranscodelyPlayer videoId={VID} token="ptk_x" start={30} muted completeAt={0.8} className="lesson" />,
    );
    const iframe = view.container.querySelector("iframe")!;
    expect(iframe.getAttribute("src")).toBe(`${PLAY}/v/${VID}?token=ptk_x&t=30&muted=1&complete_at=0.8`);
    expect(iframe.getAttribute("title")).toBe("Video player");
    expect(iframe.getAttribute("allow")).toBe("autoplay; fullscreen; picture-in-picture");
    expect(iframe.hasAttribute("data-transcodely-player")).toBe(true);
    expect(iframe.className).toBe("lesson");
    expect(iframe.style.aspectRatio).toBe("16 / 9");
  });

  it("calls the event props with the player's payloads, always the latest ones", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const onCompleted = vi.fn();
    const view = await render(<TranscodelyPlayer videoId={VID} onProgress={first} onCompleted={onCompleted} />);
    const frame = fake(view.container.querySelector("iframe"));
    fromPage(frame, fixtures.events.ready);
    fromPage(frame, fixtures.events.progress);
    await view.rerender(<TranscodelyPlayer videoId={VID} onProgress={second} onCompleted={onCompleted} />);
    fromPage(frame, fixtures.events.progress);
    fromPage(frame, fixtures.events.completed);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith({ seconds: 412.5, duration: 613, percent: 0.66 });
    expect(onCompleted).toHaveBeenCalledWith({ percent: 0.91, threshold: 0.9, previously: false });
  });

  it("changes the src of the same iframe when a prop changes", async () => {
    const view = await render(<TranscodelyPlayer videoId="vid_a" />);
    const iframe = view.container.querySelector("iframe");
    await view.rerender(<TranscodelyPlayer videoId="vid_b" token="ptk_b" />);
    expect(view.container.querySelector("iframe")).toBe(iframe);
    expect(iframe!.getAttribute("src")).toBe(`${PLAY}/v/vid_b?token=ptk_b`);
  });

  it("gives a ref the player's methods", async () => {
    const ref = createRef<TranscodelyPlayerHandle>();
    const view = await render(<TranscodelyPlayer ref={ref} videoId={VID} />);
    const frame = fake(view.container.querySelector("iframe"));
    fromPage(frame, fixtures.events.ready);
    expect(ref.current!.player).not.toBeNull();
    const seek = ref.current!.seek(42);
    const sent = frame.last("transcodely:seek")!;
    expect(sent).toMatchObject(fixtures.commands.seek);
    fromPage(frame, { ...fixtures.events.ackOk, request_id: sent.request_id });
    await expect(seek).resolves.toBe(42);
  });

  it("removes its listener on unmount", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const onReady = vi.fn();
    const view = await render(<TranscodelyPlayer videoId={VID} onReady={onReady} />);
    const frame = fake(view.container.querySelector("iframe"));
    const added = add.mock.calls.filter(([t]) => t === "message").map(([, fn]) => fn);
    expect(added.length).toBeGreaterThan(0);
    await view.unmount();
    const removed = remove.mock.calls.filter(([t]) => t === "message").map(([, fn]) => fn);
    expect(removed).toEqual(expect.arrayContaining(added));
    fromPage(frame, fixtures.events.ready);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("fetches a token before loading, and a fresh one on expiry, resuming where the viewer was", async () => {
    let n = 0;
    const getToken = vi.fn(async () => `ptk_${++n}`);
    const onError = vi.fn();
    const view = await render(<TranscodelyPlayer videoId={VID} getToken={getToken} onError={onError} />);
    const iframe = view.container.querySelector("iframe")!;
    await waitFor(() => expect(iframe.getAttribute("src")).toBe(`${PLAY}/v/${VID}?token=ptk_1`));
    const frame = fake(iframe);
    fromPage(frame, fixtures.events.ready);
    fromPage(frame, fixtures.events.stateTimeupdate);
    fromPage(frame, fixtures.events.errorExpired);
    expect(onError).toHaveBeenCalledWith({ code: "expired" });
    await waitFor(() => expect(iframe.getAttribute("src")).toBe(`${PLAY}/v/${VID}?token=ptk_2&t=306`));
    expect(getToken).toHaveBeenCalledTimes(2);
  });

  it("renders no src until the token arrives, and reports a failed fetch", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 500 }));
    const onError = vi.fn();
    const view = await render(<TranscodelyPlayer videoId={VID} tokenUrl="/api/token" onError={onError} />);
    expect(view.container.querySelector("iframe")!.hasAttribute("src")).toBe(false);
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0]![0]).toMatchObject({ code: "load_failed" });
  });

  it("renders an iframe without a src while the video is not known yet", async () => {
    const view = await render(<TranscodelyPlayer videoId={undefined} />);
    expect(view.container.querySelector("iframe")!.hasAttribute("src")).toBe(false);
    await view.rerender(<TranscodelyPlayer videoId={VID} />);
    expect(view.container.querySelector("iframe")!.getAttribute("src")).toBe(`${PLAY}/v/${VID}`);
  });

  it("renders no src for an unsafe one, and reports it", async () => {
    const onError = vi.fn();
    const view = await render(<TranscodelyPlayer src="javascript:alert(document.domain)//" onError={onError} />);
    expect(view.container.querySelector("iframe")!.hasAttribute("src")).toBe(false);
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0]![0]).toMatchObject({ code: "load_failed" });
    expect(onError.mock.calls[0]![0].cause).toBeInstanceOf(TypeError);
  });

  it("survives StrictMode's double mount with one live player", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const ref = createRef<TranscodelyPlayerHandle>();
    const onReady = vi.fn();
    const view = await render(
      <StrictMode>
        <TranscodelyPlayer ref={ref} videoId={VID} onReady={onReady} />
      </StrictMode>,
    );
    const live = add.mock.calls.filter(([t]) => t === "message").length - remove.mock.calls.filter(([t]) => t === "message").length;
    expect(live).toBe(1);
    const frame = fake(view.container.querySelector("iframe"));
    fromPage(frame, fixtures.events.ready);
    expect(onReady).toHaveBeenCalledTimes(1);
    const seek = ref.current!.seek(3);
    fromPage(frame, { ...fixtures.events.ackOk, request_id: frame.last("transcodely:seek")!.request_id });
    await expect(seek).resolves.toBe(3);
  });

  it("hydrates server HTML without a mismatch", async () => {
    const errors = vi.spyOn(console, "error");
    const ui = <TranscodelyPlayer videoId={VID} token="ptk_x" title="Lesson" />;
    const container = document.createElement("div");
    container.innerHTML = renderToString(ui);
    document.body.appendChild(container);
    const before = container.querySelector("iframe");
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => {
      root = hydrateRoot(container, ui);
    });
    expect(container.querySelector("iframe")).toBe(before);
    // happy-dom reports each iframe it declines to load; anything else React logged is a failure.
    const reactErrors = errors.mock.calls.filter(([e]) => !String(e).includes("Iframe page loading is disabled"));
    expect(reactErrors).toEqual([]);
    await act(async () => root.unmount());
  });
});

describe("useTranscodelyPlayer", () => {
  it("attaches a player to your own iframe", async () => {
    const onReady = vi.fn();
    let seen: unknown = "unset";
    function Own() {
      const ref = useRef<HTMLIFrameElement>(null);
      seen = useTranscodelyPlayer(ref, { onReady });
      return <iframe ref={ref} src={`${PLAY}/v/${VID}`} title="mine" />;
    }
    const view = await render(<Own />);
    expect(seen).not.toBeNull();
    const frame = fake(view.container.querySelector("iframe"));
    fromPage(frame, fixtures.events.ready);
    expect(onReady).toHaveBeenCalledWith(expect.objectContaining({ videoId: VID, duration: 613 }));
  });
});
