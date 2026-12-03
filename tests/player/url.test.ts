import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_PLAYER_ORIGIN,
  canRefreshToken,
  fetchPlayerToken,
  playerUrl,
  resolvePlayerSrc,
} from "../../src/player/index.js";

afterEach(() => vi.unstubAllGlobals());

describe("playerUrl", () => {
  it("builds the hosted player page from a video id", () => {
    expect(playerUrl({ videoId: "vid_a1b2c3d4e5f6g7" })).toBe(`${DEFAULT_PLAYER_ORIGIN}/v/vid_a1b2c3d4e5f6g7`);
  });

  it("maps every option to its documented query parameter", () => {
    const url = new URL(
      playerUrl({
        videoId: "vid_a",
        token: "ptk_h.c.s",
        start: 90.7,
        autoplay: true,
        muted: true,
        loop: true,
        completeAt: 0.8,
      }),
    );
    expect(url.origin + url.pathname).toBe("https://play.transcodely.com/v/vid_a");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      token: "ptk_h.c.s",
      t: "90",
      autoplay: "1",
      muted: "1",
      loop: "1",
      complete_at: "0.8",
    });
  });

  it("leaves out what is off or meaningless", () => {
    expect(playerUrl({ videoId: "vid_a", autoplay: false, muted: false, start: 0, completeAt: Number.NaN })).toBe(
      "https://play.transcodely.com/v/vid_a",
    );
  });

  it("adds to a full src, keeping its parameters", () => {
    expect(playerUrl({ src: "https://play.transcodely.com/v/vid_a?complete_at=0.5", token: "ptk_x" })).toBe(
      "https://play.transcodely.com/v/vid_a?complete_at=0.5&token=ptk_x",
    );
  });

  it("takes another player origin", () => {
    expect(playerUrl({ videoId: "vid_a", origin: "http://localhost:8080" })).toBe("http://localhost:8080/v/vid_a");
  });

  it("refuses a video id that would leave the /v/ path, and no video at all", () => {
    expect(() => playerUrl({ videoId: "../admin" })).toThrow(TypeError);
    expect(() => playerUrl({ videoId: "vid_a?x=1" })).toThrow(TypeError);
    expect(() => playerUrl({})).toThrow(/videoId or a src/);
  });
});

describe("token sources", () => {
  it("can refresh only with getToken or tokenUrl", () => {
    expect(canRefreshToken({ token: "ptk_x" })).toBe(false);
    expect(canRefreshToken({ tokenUrl: "/t" })).toBe(true);
    expect(canRefreshToken({ getToken: () => "ptk_x" })).toBe(true);
  });

  it("prefers getToken, then tokenUrl, then the given token", async () => {
    const fetch = vi.fn(async () => new Response('{"token":"ptk_from_url"}'));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchPlayerToken({ token: "ptk_static", tokenUrl: "/t", getToken: async () => "ptk_fn" })).toBe("ptk_fn");
    expect(fetch).not.toHaveBeenCalled();
    expect(await fetchPlayerToken({ token: "ptk_static", tokenUrl: "/t" })).toBe("ptk_from_url");
    expect(await fetchPlayerToken({ token: "ptk_static" })).toBe("ptk_static");
    expect(await fetchPlayerToken({})).toBeUndefined();
  });

  it("fetches tokenUrl with the page's cookies, reading JSON or plain text", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"token":"ptk_json"}', { headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response("ptk_text\n"));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchPlayerToken({ tokenUrl: "/api/token?video=vid_a" })).toBe("ptk_json");
    expect(await fetchPlayerToken({ tokenUrl: "/api/token?video=vid_a" })).toBe("ptk_text");
    expect(fetch.mock.calls[0]![0]).toBe("/api/token?video=vid_a");
    expect(fetch.mock.calls[0]![1]).toMatchObject({ credentials: "same-origin" });
  });

  it("fails on an error status and on a token that is not a string", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 403 })));
    await expect(fetchPlayerToken({ tokenUrl: "/t" })).rejects.toThrow(/403/);
    await expect(fetchPlayerToken({ getToken: () => 42 as unknown as string })).rejects.toThrow(TypeError);
  });

  it("resolves the src with the fetched token", async () => {
    expect(await resolvePlayerSrc({ videoId: "vid_a", getToken: async () => "ptk_new", start: 3 })).toBe(
      "https://play.transcodely.com/v/vid_a?token=ptk_new&t=3",
    );
  });
});
