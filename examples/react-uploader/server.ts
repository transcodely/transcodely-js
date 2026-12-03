// The server half of the React example, as Next.js App Router route handlers.
// Put each export in its own file:
//
//   app/api/transcodely/upload/route.ts   export { POST } from upload
//   app/api/videos/ready/route.ts         export { GET } from ready
//   app/api/playback-token/route.ts       export { GET } from playbackToken
//
// Env: TRANSCODELY_API_KEY, TRANSCODELY_UPLOAD_SECRET (32+ characters),
// TRANSCODELY_PLAYBACK_KEY_ID, TRANSCODELY_PLAYBACK_SECRET, TRANSCODELY_APP_ID.
import { Transcodely, VideoFailedError, WaitTimeoutError, signPlaybackToken } from "@transcodely/sdk";
import { createUploadHandler } from "@transcodely/sdk/upload/server";

const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });

/** Replace with your own session lookup. */
async function currentUser(request: Request): Promise<{ id: string } | null> {
  return request.headers.get("cookie") ? { id: "user_8841" } : null;
}

export const upload = {
  POST: createUploadHandler({
    client,
    authorize: async (request) => {
      const user = await currentUser(request);
      if (!user) return { allow: false, status: 401 };
      return {
        allow: true,
        subject: user.id,
        defaults: { appId: process.env.TRANSCODELY_APP_ID!, visibility: "private", tags: [`user:${user.id}`] },
      };
    },
  }),
};

/** Waits up to 25 s for the video; the page asks again while it is still processing. */
export const ready = {
  async GET(request: Request): Promise<Response> {
    if (!(await currentUser(request))) return new Response(null, { status: 401 });
    const id = new URL(request.url).searchParams.get("video") ?? "";
    try {
      await client.videos.waitUntilReady(id, { timeoutMs: 25_000 });
      return Response.json({ status: "ready" });
    } catch (err) {
      if (err instanceof WaitTimeoutError) return Response.json({ status: "processing" });
      if (err instanceof VideoFailedError) return Response.json({ status: "failed", message: err.message });
      throw err;
    }
  },
};

export const playbackToken = {
  async GET(request: Request): Promise<Response> {
    const user = await currentUser(request);
    if (!user) return new Response(null, { status: 401 });
    const videoId = new URL(request.url).searchParams.get("video") ?? "";
    // Check here that this user may watch this video.
    const token = signPlaybackToken({
      keyId: process.env.TRANSCODELY_PLAYBACK_KEY_ID!,
      secret: process.env.TRANSCODELY_PLAYBACK_SECRET!,
      videoId,
      viewerId: user.id,
    });
    return Response.json({ token }, { headers: { "cache-control": "no-store" } });
  },
};
