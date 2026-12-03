// Upload a file from disk, wait until it can play, and print where to watch it.
//
//   TRANSCODELY_API_KEY=ak_… tsx upload-node.ts ./talk.mp4 app_k1l2m3n4o5
import { Transcodely, VideoFailedError, WaitTimeoutError } from "@transcodely/sdk";

const [path, appId] = process.argv.slice(2);
if (!path || !appId) {
  console.error("usage: tsx upload-node.ts <file> <app_id>");
  process.exit(1);
}

const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });

const uploaded = await client.uploads.putFile(path, {
  appId,
  title: path.split("/").pop(),
  onProgress: (p) => process.stdout.write(`\ruploading ${p.percent}%`),
});
console.log(`\nuploaded ${uploaded.id}, ${uploaded.status}`);

try {
  const video = await client.videos.waitUntilReady(uploaded.id, { timeoutMs: 30 * 60 * 1000 });
  // embedUrl is absent for a private video: play it with a playback token instead.
  console.log("ready:", video.embedUrl ?? `${video.id} (private)`);
} catch (err) {
  if (err instanceof VideoFailedError) console.error("failed:", err.message);
  else if (err instanceof WaitTimeoutError) console.error("still processing; check again later");
  else throw err;
  process.exit(1);
}
