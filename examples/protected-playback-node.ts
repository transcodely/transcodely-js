// Protected playback with no framework: a Node server that signs playback
// tokens locally (no API call) and serves a page with the hosted player.
//
//   TRANSCODELY_PLAYBACK_KEY_ID=psk_… TRANSCODELY_PLAYBACK_SECRET=pss_… tsx protected-playback-node.ts
//
// GET /lesson/vid_…            a page with the player, token already in its src
// GET /api/playback-token?video=vid_…   { "token": "ptk_…" }, for the SDK's
//   <TranscodelyPlayer tokenUrl> / <transcodely-player token-url>, which call
//   it again when a token expires.
import { createServer } from "node:http";

import { signPlaybackToken } from "@transcodely/sdk";
import { playerUrl } from "@transcodely/sdk/player";

const keyId = process.env.TRANSCODELY_PLAYBACK_KEY_ID!;
const secret = process.env.TRANSCODELY_PLAYBACK_SECRET!;

/** Replace with your own session check; return null to refuse. */
function viewerFor(_cookie: string | undefined): string | null {
  return "user_8841";
}

/** Replace with your own rule: may this viewer watch this video? */
function mayWatch(_viewerId: string, videoId: string): boolean {
  return /^vid_[A-Za-z0-9]+$/.test(videoId);
}

function tokenFor(viewerId: string, videoId: string): string {
  // One hour, the viewer's own opaque id (enables viewer progress), completion at 90%.
  return signPlaybackToken({ keyId, secret, videoId, viewerId, expiresIn: 3600, completeAt: 0.9 });
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const viewerId = viewerFor(req.headers.cookie);
  if (!viewerId) {
    res.writeHead(401).end();
    return;
  }

  if (url.pathname === "/api/playback-token") {
    const videoId = url.searchParams.get("video") ?? "";
    if (!mayWatch(viewerId, videoId)) {
      res.writeHead(403).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ token: tokenFor(viewerId, videoId) }));
    return;
  }

  const lesson = /^\/lesson\/([^/]+)$/.exec(url.pathname);
  if (lesson && mayWatch(viewerId, lesson[1]!)) {
    const src = playerUrl({ videoId: lesson[1]!, token: tokenFor(viewerId, lesson[1]!) });
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(`<!doctype html><title>Lesson</title>
<iframe src="${escape(src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen
  style="width:100%;aspect-ratio:16/9;border:0"></iframe>`);
    return;
  }

  res.writeHead(404).end();
}).listen(3000, () => console.log("http://localhost:3000/lesson/vid_a1b2c3d4e5f6g7"));
