/**
 * On a server (no window, no document, no custom elements) the player
 * subpaths import and do nothing: nothing is read from `window` at import
 * time, and the element is defined only by `register()`.
 */
import { describe, expect, it } from "vitest";

describe("the player subpath without a DOM", () => {
  it("runs with no DOM at all", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
    expect(typeof customElements).toBe("undefined");
  });

  it("imports, builds URLs, and register() is a no-op", async () => {
    const mod = await import("../../src/player/index.js");
    expect(mod.register()).toBeUndefined();
    expect(mod.playerUrl({ videoId: "vid_a", token: "ptk_x" })).toBe("https://play.transcodely.com/v/vid_a?token=ptk_x");
  });

  it("the auto-registering entry imports without throwing", async () => {
    await expect(import("../../src/player/define.js")).resolves.toBeDefined();
  });

  it("a Player needs a window", async () => {
    const { Player } = await import("../../src/player/index.js");
    const iframe = { tagName: "IFRAME", src: "", addEventListener() {} } as unknown as HTMLIFrameElement;
    expect(() => new Player(iframe)).toThrow(/browser window/);
  });
});
