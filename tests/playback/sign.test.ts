/**
 * signPlaybackToken: the local playback-token signer.
 *
 * The contract vector (player CONTRACT.md §2.5, also pinned server-side in
 * api internal/services/playbacktoken/vector_test.go) must be reproduced byte
 * for byte. The extra vectors below were produced by the API's own
 * playbacktoken.Sign (api 79873826) from the inputs shown, to pin the JSON
 * escaping (U+2028/U+2029, control characters, HTML characters, slashes,
 * non-ASCII) and the cmp claim, which the contract vector does not exercise.
 */

import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { InvalidRequestError } from "../../src/errors.js";
import { signPlaybackToken, type SignPlaybackTokenParams } from "../../src/index.js";

const SECRET = "pss_dGVzdC12ZWN0b3Itc2VjcmV0LWRvLW5vdC11c2UtMDE";
const KEY_ID = "psk_testvector0001";
const VIDEO_ID = "vid_testvector0001";
const NOW = () => 1800000000;

const CONTRACT_EXPECTED =
  "ptk_eyJhbGciOiJIUzI1NiIsImtpZCI6InBza190ZXN0dmVjdG9yMDAwMSIsInR5cCI6IkpXVCJ9.eyJ2aWQiOiJ2aWRfdGVzdHZlY3RvcjAwMDEiLCJzdWIiOiJ1c2VyXzg4NDEiLCJleHAiOjE4MDAwMTQ0MDAsIm92bCI6ImFuYUBleGFtcGxlLmNvbSIsIm1yIjoiMTA4MHAifQ.fB9UQjBsfckJGZPX7uILOckTn24-15tnbm7KJq94VVo";

const base = (over: Partial<SignPlaybackTokenParams> = {}): SignPlaybackTokenParams => ({
  keyId: KEY_ID,
  secret: SECRET,
  videoId: VIDEO_ID,
  now: NOW,
  ...over,
});

function decodeSegment(seg: string): string {
  return Buffer.from(seg, "base64url").toString("utf8");
}

describe("signPlaybackToken: shared vectors", () => {
  it("reproduces the player contract §2.5 vector byte for byte", () => {
    const token = signPlaybackToken({
      keyId: "psk_testvector0001",
      secret: "pss_dGVzdC12ZWN0b3Itc2VjcmV0LWRvLW5vdC11c2UtMDE",
      videoId: "vid_testvector0001",
      viewerId: "user_8841",
      overlayText: "ana@example.com",
      maxResolution: "1080p",
      expiresIn: 14400,
      now: () => 1800000000,
    });
    expect(token).toBe(CONTRACT_EXPECTED);
  });

  it("defaults expiresIn to 14400 (the contract vector without expiresIn)", () => {
    const token = signPlaybackToken(
      base({ viewerId: "user_8841", overlayText: "ana@example.com", maxResolution: "1080p" }),
    );
    expect(token).toBe(CONTRACT_EXPECTED);
  });

  it("escapes JSON exactly as the API's signer does", () => {
    const token = signPlaybackToken(
      base({
        viewerId: "user/1<&>\u00e9",
        overlayText: "a\u2028b\u2029c\n\t\"\\</script>&\u007f\u0085\u0001\u{1F600}",
        maxResolution: "720p",
        expiresIn: 3600,
      }),
    );
    expect(token).toBe(
      "ptk_eyJhbGciOiJIUzI1NiIsImtpZCI6InBza190ZXN0dmVjdG9yMDAwMSIsInR5cCI6IkpXVCJ9.eyJ2aWQiOiJ2aWRfdGVzdHZlY3RvcjAwMDEiLCJzdWIiOiJ1c2VyLzE8Jj7DqSIsImV4cCI6MTgwMDAwMzYwMCwib3ZsIjoiYVx1MjAyOGJcdTIwMjljXG5cdFwiXFw8L3NjcmlwdD4mf8KFXHUwMDAx8J-YgCIsIm1yIjoiNzIwcCJ9.ZGcuH0nvhkaqdn-0oPaovBqlox7-6TZobU5Ma4JNIGY",
    );
    const claims = decodeSegment(token.split(".")[1]!);
    expect(claims).toContain("\\u2028");
    expect(claims).toContain("\\u0001");
    expect(claims).toContain("</script>&");
    expect(claims).toContain("user/1<&>\u00e9");
  });

  it("emits cmp last, as the API's signer does", () => {
    expect(signPlaybackToken(base({ viewerId: "u", completeAt: 0.75, expiresIn: 60 }))).toBe(
      "ptk_eyJhbGciOiJIUzI1NiIsImtpZCI6InBza190ZXN0dmVjdG9yMDAwMSIsInR5cCI6IkpXVCJ9.eyJ2aWQiOiJ2aWRfdGVzdHZlY3RvcjAwMDEiLCJzdWIiOiJ1IiwiZXhwIjoxODAwMDAwMDYwLCJjbXAiOjAuNzV9.pTERkZ1c1M36aP2SCMsQxHFJCJPzwhrcamnfjX3_YXo",
    );
    expect(
      signPlaybackToken(base({ overlayText: "x", maxResolution: "2160p", completeAt: 1, expiresIn: 86400 })),
    ).toBe(
      "ptk_eyJhbGciOiJIUzI1NiIsImtpZCI6InBza190ZXN0dmVjdG9yMDAwMSIsInR5cCI6IkpXVCJ9.eyJ2aWQiOiJ2aWRfdGVzdHZlY3RvcjAwMDEiLCJleHAiOjE4MDAwODY0MDAsIm92bCI6IngiLCJtciI6IjIxNjBwIiwiY21wIjoxfQ.zvwGv7zthRyJdWfK2kZ5_HToXE1PzZS5mxzsUWQCzsg",
    );
  });

  it("leaves every optional claim out when unset", () => {
    const token = signPlaybackToken(base());
    expect(token).toBe(
      "ptk_eyJhbGciOiJIUzI1NiIsImtpZCI6InBza190ZXN0dmVjdG9yMDAwMSIsInR5cCI6IkpXVCJ9.eyJ2aWQiOiJ2aWRfdGVzdHZlY3RvcjAwMDEiLCJleHAiOjE4MDAwMTQ0MDB9.QlHTI7uA11ax0qm_6QFw7zYu0t6SRQcqbFgiex97Q_M",
    );
    expect(decodeSegment(token.split(".")[1]!)).toBe('{"vid":"vid_testvector0001","exp":1800014400}');
  });
});

describe("signPlaybackToken: round trip", () => {
  it("verifies with an independently computed HMAC (WebCrypto) and decodes to the inputs", async () => {
    const token = signPlaybackToken(
      base({ viewerId: "user_8841", overlayText: "Ana \u00c9", completeAt: 0.5, expiresIn: 600 }),
    );
    expect(token.startsWith("ptk_")).toBe(true);
    const [h, c, sig] = token.slice(4).split(".") as [string, string, string];

    const key = await globalThis.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      Buffer.from(sig, "base64url"),
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(ok).toBe(true);
    // A different secret does not verify.
    const other = createHmac("sha256", `${SECRET}x`).update(`${h}.${c}`).digest("base64url");
    expect(other).not.toBe(sig);

    expect(JSON.parse(decodeSegment(h))).toEqual({ alg: "HS256", kid: KEY_ID, typ: "JWT" });
    expect(JSON.parse(decodeSegment(c))).toEqual({
      vid: VIDEO_ID,
      sub: "user_8841",
      exp: 1800000600,
      ovl: "Ana \u00c9",
      cmp: 0.5,
    });
    // No padding anywhere.
    expect(token).not.toContain("=");
  });

  it("uses the real clock by default", () => {
    const before = Math.floor(Date.now() / 1000);
    const token = signPlaybackToken({ keyId: KEY_ID, secret: SECRET, videoId: VIDEO_ID, expiresIn: 60 });
    const { exp } = JSON.parse(decodeSegment(token.split(".")[1]!)) as { exp: number };
    expect(exp).toBeGreaterThanOrEqual(before + 60);
    expect(exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 60);
  });
});

describe("signPlaybackToken: limits", () => {
  it("accepts the boundaries", () => {
    expect(() => signPlaybackToken(base({ expiresIn: 60 }))).not.toThrow();
    expect(() => signPlaybackToken(base({ expiresIn: 86400 }))).not.toThrow();
    expect(() => signPlaybackToken(base({ viewerId: "a".repeat(128) }))).not.toThrow();
    // 128 four-byte characters: 256 UTF-16 units, 512 bytes, still allowed.
    expect(() => signPlaybackToken(base({ viewerId: "\u{1F600}".repeat(128) }))).not.toThrow();
    expect(() => signPlaybackToken(base({ overlayText: "\u{1F600}".repeat(80) }))).not.toThrow();
    expect(() => signPlaybackToken(base({ completeAt: 0.1 }))).not.toThrow();
    expect(() => signPlaybackToken(base({ completeAt: 1.0 }))).not.toThrow();
    for (const mr of ["480p", "720p", "1080p", "1440p", "2160p"] as const) {
      expect(() => signPlaybackToken(base({ maxResolution: mr }))).not.toThrow();
    }
  });

  const refusals: Array<[string, Partial<SignPlaybackTokenParams>, string]> = [
    ["a 129-character viewer id", { viewerId: "a".repeat(129) }, "viewerId"],
    ["129 four-byte characters", { viewerId: "\u{1F600}".repeat(129) }, "viewerId"],
    ["an empty viewer id", { viewerId: "" }, "viewerId"],
    ["128 characters over 512 JSON bytes", { viewerId: "\u2028".repeat(128) }, "viewerId"],
    ["a NUL in the viewer id", { viewerId: "user\u0000" }, "viewerId"],
    ["a DEL in the viewer id", { viewerId: "user\u007f" }, "viewerId"],
    ["a C1 control (NEL) in the viewer id", { viewerId: "user\u0085" }, "viewerId"],
    ["a tab in the viewer id", { viewerId: "user\t1" }, "viewerId"],
    ["a lone surrogate in the viewer id", { viewerId: "user\ud800" }, "viewerId"],
    ["an empty overlay", { overlayText: "" }, "overlayText"],
    ["an 81-character overlay", { overlayText: "a".repeat(81) }, "overlayText"],
    ["an unknown max resolution", { maxResolution: "4k" as never }, "maxResolution"],
    ["the uppercase enum spelling", { maxResolution: "RESOLUTION_1080P" as never }, "maxResolution"],
    ["expiresIn 59", { expiresIn: 59 }, "expiresIn"],
    ["expiresIn 86401", { expiresIn: 86401 }, "expiresIn"],
    ["a fractional expiresIn", { expiresIn: 600.5 }, "expiresIn"],
    ["a NaN expiresIn", { expiresIn: Number.NaN }, "expiresIn"],
    ["completeAt 0.09", { completeAt: 0.09 }, "completeAt"],
    ["completeAt 1.01", { completeAt: 1.01 }, "completeAt"],
    ["a NaN completeAt", { completeAt: Number.NaN }, "completeAt"],
    ["an empty key id", { keyId: "" }, "keyId"],
    ["an oversized key id", { keyId: `psk_${"a".repeat(61)}` }, "keyId"],
    ["an empty secret", { secret: "" }, "secret"],
    ["an empty video id", { videoId: "" }, "videoId"],
  ];

  it.each(refusals)("refuses %s, naming the field", (_name, over, field) => {
    let err: unknown;
    try {
      signPlaybackToken(base(over));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(InvalidRequestError);
    const e = err as InvalidRequestError;
    expect(e.errors).toHaveLength(1);
    expect(e.errors[0]!.field).toBe(field);
    expect(e.message).toContain(field);
    expect(e.httpStatus).toBeUndefined();
  });

  it.each([
    ["a lone high surrogate in the key id", { keyId: "psk_\ud800" }, "keyId"],
    ["a lone low surrogate in the key id", { keyId: "psk_\udc00x" }, "keyId"],
    ["a lone high surrogate in the video id", { videoId: "vid_\ud800" }, "videoId"],
    ["a lone low surrogate in the video id", { videoId: "vid_\udfffx" }, "videoId"],
    ["a non-string key id", { keyId: 42 as never }, "keyId"],
    ["a non-string video id", { videoId: null as never }, "videoId"],
  ] as Array<[string, Partial<SignPlaybackTokenParams>, string]>)(
    "refuses %s, naming the field and never the secret",
    (_name, over, field) => {
      let err: unknown;
      try {
        signPlaybackToken(base(over));
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(InvalidRequestError);
      const e = err as InvalidRequestError;
      expect(e.errors[0]!.field).toBe(field);
      const dump = [e.message, String(e), e.stack ?? "", JSON.stringify(e), JSON.stringify(e.errors)].join("\n");
      expect(dump).not.toContain(SECRET);
    },
  );

  it("never puts the secret (or any input value) in an error", () => {
    const secret = "pss_SuperSecretValueThatMustNeverLeak0000000000";
    const values = [secret, "VIEWERVALUE", "OVERLAYVALUE", "psk_KEYVALUE", "vid_VIDEOVALUE"];
    const cases: Array<Partial<SignPlaybackTokenParams>> = [
      ...refusals.map(([, over]) => over),
      { viewerId: `VIEWERVALUE${"a".repeat(130)}` },
      { overlayText: `OVERLAYVALUE${"a".repeat(80)}` },
      { keyId: `psk_KEYVALUE${"a".repeat(64)}` },
      { videoId: "vid_VIDEOVALUE", expiresIn: 1 },
      { secret: `${secret}\ud800` },
    ];
    let checked = 0;
    for (const over of cases) {
      let err: unknown;
      try {
        signPlaybackToken({ keyId: KEY_ID, videoId: VIDEO_ID, now: NOW, ...over, secret: over.secret ?? secret });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(InvalidRequestError);
      const e = err as InvalidRequestError;
      const dump = [
        e.message,
        String(e),
        e.stack ?? "",
        JSON.stringify(e),
        JSON.stringify(e.errors),
        JSON.stringify(e.raw ?? null),
        Object.prototype.toString.call(e),
      ].join("\n");
      for (const v of values) expect(dump).not.toContain(v);
      checked++;
    }
    expect(checked).toBe(cases.length);
  });
});
