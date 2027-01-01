# @transcodely/sdk

Official TypeScript / Node SDK for [Transcodely](https://www.transcodely.com) — encode
video into HLS, DASH and MP4 and write it to your own S3, GCS or R2 bucket, with DRM,
signed playback and deterministic output paths. Or let Transcodely host and deliver it.

```bash
npm install @transcodely/sdk
```

## Quick start

```ts
import { Transcodely, OutputFormat, VideoCodec, Resolution } from "@transcodely/sdk";

const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });

// Create a job
const job = await client.jobs.create({
  inputUrl: "https://example.com/source.mp4",
  // Write outputs to Transcodely-managed storage. Drop `managed` and set
  // `outputOriginId: "ori_..."` to write to your own configured origin.
  managed: true,
  outputs: [{
    type: OutputFormat.HLS,
    video: [
      { codec: VideoCodec.H264, resolution: Resolution.RESOLUTION_1080P },
      { codec: VideoCodec.H264, resolution: Resolution.RESOLUTION_720P },
    ],
  }],
  // Optional: encode only a sub-range of the input. Applies job-wide and
  // reduces cost (billing keys off the produced output duration). Omit
  // `endSeconds` (or leave 0) to encode through to the end of the input.
  clip: { startSeconds: 2, endSeconds: 7 },
});

console.log(job.id); // "job_a1b2c3d4e5f6"

// Wait until it is done. Rejects with JobFailedError if it fails, is canceled
// or only partly succeeds.
const done = await client.jobs.waitUntilDone(job.id, { timeoutMs: 60 * 60 * 1000 });
console.log(done.outputs.length);
```

## Upload a file

`client.uploads.putFile` takes a file from your disk to a hosted, playable
video in one call. It opens the upload, pushes the bytes straight to object
storage, and tells the API the bytes landed — the API never proxies the media.

```ts
const video = await client.uploads.putFile("./talk.mp4", {
  appId: "app_k1l2m3n4o5",
  title: "Conference talk",
  onProgress: (p) => process.stdout.write(`\r${p.percent}%`),
});

console.log(video.id, video.status); // "vid_a1b2c3d4e5f6g7" "processing"
```

The transcode starts on its own as soon as the upload completes, so the video
comes back already `processing`. `await client.videos.waitUntilReady(video.id)`
resolves once it is `ready` (see [Wait for a job or a video](#wait-for-a-job-or-a-video)),
or subscribe to the `video.ready` webhook.

Pass `autoCaptions: true` to generate captions inline with the transcode, and
add `autoInsights: true` to also run AI insights over those captions (requires
`autoCaptions`; EUR 0.05 per video + EUR 0.005 per source minute on top of
captions).

**The app does not need managed hosting turned on first.** An app that has never
hosted anything is provisioned by the create call itself — bucket, managed
origin and CDN pull zone — which is why a first upload takes a few seconds
longer than the ones after it. Two things can still refuse it, and they are
worth telling apart:

- `hosting_provisioning_failed` — provisioning did not complete. Nothing was
  created, so the identical call is safe to retry.
- a billing or admission code — `billing_past_due`,
  `outstanding_balance_exceeded`, `limit_exceeded`, `intake_paused`,
  `app_suspended`. These are about the account, not about hosting, and retrying
  will not clear them.

**Sources.** A filesystem path, a `Blob`/`File`, or a `ReadableStream`. A path
and a `File` supply their own name and size; a bare `Blob` needs `filename`,
and a stream needs both `filename` and `sizeBytes` because the API has to know
the total before the first byte moves.

```ts
await client.uploads.putFile(blob, { appId, filename: "talk.mp4" });
await client.uploads.putFile(stream, { appId, filename: "talk.mp4", sizeBytes: 734003200 });
```

**How it moves the bytes.** A file that fits in one part goes up as a single
`PUT`. Anything larger becomes an S3 multipart upload: parts are uploaded
`concurrency` at a time (default 4), a part that fails on a 5xx, 429, 408 or a
network error is retried with jittered backoff, and a presigned URL that has
expired is re-signed and retried. If the upload cannot finish, the multipart
upload is aborted server-side before the error is thrown — nothing sweeps
orphaned multipart uploads, so an abandoned one would cost storage forever.

**Knobs.**

| Option | Default | Notes |
| --- | --- | --- |
| `partSize` | 25 MiB | Raised to the 5 MiB S3 minimum, and further if 10,000 parts would not cover the file. |
| `concurrency` | 4 | Parts in flight at once. For a stream source this also caps how much is buffered. |
| `maxRetries` | 4 | Retries per part, after the first attempt. |
| `signal` | — | Aborts the upload and the multipart upload behind it. |
| `onProgress` | — | Called once per completed part, not per byte. |

**Limits and errors.** The platform ceiling is 5 GB; an empty file or one over
the ceiling is refused before the first request. Transfer failures throw
`UploadError` (`UploadAbortedError` when your `signal` fired); everything the
API itself refuses keeps its usual error class. An error never contains a
presigned URL: a storage failure names only the storage host. Storage PUTs do
not follow redirects; a redirect fails the part. (The browser uploader in
`@transcodely/sdk/upload` sends parts with `XMLHttpRequest` for byte progress,
and XHR follows redirects with no way to turn that off; only its `fetch`
fallback refuses them.)

If the call that opens the upload reached the API but its answer was lost, the
SDK's retry cannot get that answer back (it holds the presigned URLs, which the
API never stores for replay). From API 5.53.1 that throws
`UploadAlreadyCreatedError`, an `UploadError` whose `videoId` (and `uploadId`
for a multipart upload) name what the first attempt created, so you can delete
that video or abort its upload instead of leaving it in `uploading`. Older API
versions answer with a plain `ConflictError` instead.

```ts
import { UploadAbortedError, UploadAlreadyCreatedError, UploadError } from "@transcodely/sdk";
```

Need finer control? The individual RPCs are still there on `client.videos`
(`createUpload`, `createMultipartUpload`, `getUploadPartUrls`,
`getMultipartUpload`, `completeMultipartUpload`, `abortMultipartUpload`).

## Command line

The same flows from a shell, with no code:

```bash
npx @transcodely/sdk upload ./talk.mp4
npx @transcodely/sdk upload https://example.com/talk.mp4 --wait
npx @transcodely/sdk --help
```

The CLI ships inside this package as its `transcodely-sdk` bin, so in a project
that depends on the SDK it is also `npx transcodely-sdk`. It is a separate
build (`dist/bin/`) that the library entry never imports: importing
`@transcodely/sdk`, in Node or a browser bundle, does not load any of it. The
source and full reference live in [`packages/cli`](packages/cli/README.md).

## Read the output report

Every completed output carries a report of what the produced file actually
turned out to be — measured from the encoded file rather than copied from the
request — plus the verdict of comparing those measurements against what was
asked for.

```ts
import type { OutputReport } from "@transcodely/sdk";

const done = await client.jobs.get(job.id);

for (const output of done.outputs) {
  const report: OutputReport | undefined = output.report;
  if (!report) continue; // not measured — never "nothing wrong"

  console.log(
    output.id,
    report.video?.codec,
    `${report.video?.width}x${report.video?.height}`,
    `${report.durationSeconds}s`,
  );

  if (report.verdict && !report.verdict.matchesRequest) {
    for (const m of report.verdict.mismatches) {
      console.log(`  ${m.field}: asked for ${m.expected}, got ${m.actual}`);
    }
  }
}
```

Branch on `m.field` — it comes from a fixed vocabulary (`video.codec`,
`video.resolution`, `duration_seconds`, …) — rather than on the values beside
it. For an ABR ladder the facts describe the highest-resolution rendition, the
same one the verdict judges; per-rendition detail stays in `variantResults`.

An output encoded with per-title content-aware analysis also carries
`report.contentAware`: the VMAF target the search aimed at, the score it reached
on its samples, and the CRF it chose. It describes the SEARCH, not the delivered
file — `vmafAchieved` scores short samples taken before the real encode, which is
never scored itself. It is `undefined` on every ordinary output.

It also carries the whole curve the search measured: `seedCrf` (the CRF the
rung would have used without per-title — compare it with `crfChosen` to see
what changed), `metTarget` (whether the search reached `vmafTarget`; `false`
means `crfChosen` is only the best-scoring point it measured), and `probes[]`
(`OutputReportContentAwareProbe[]`, one entry per sample the search measured,
in order — each with `crf`, `vmaf`, and `bitrateKbps`). Two probes' bitrates
compare directly since every sample is the same cut of the source, so the
ratio between the `seedCrf` probe and the `crfChosen` probe is the honest
per-title saving on that sample. `bitrateKbps` is the sample's VIDEO-ONLY
bitrate — the search's cuts drop audio, subtitles and data — so don't compare
it to a delivered output's muxed `averageBitrateKbps`. All three fields are
`undefined`/empty on reports from workers older than 1.29.0.

## AI captions

Add auto-generated captions to any output with a `generate` subtitle track.
Leave `language` empty (or set `"auto"`) to auto-detect the spoken language, or
pass an ISO 639-2 code to force one. A per-job fee is metered by source minute
and surfaced on `job.fees`; the produced captions show up on `job.subtitleResults`
with `autoGenerated: true`.

```ts
import { Transcodely, OutputFormat, VideoCodec, Resolution, SubtitleOperation } from "@transcodely/sdk";

const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });

// Generate captions while transcoding a new source.
await client.jobs.create({
  inputUrl: "https://example.com/source.mp4",
  managed: true,
  outputs: [{
    type: OutputFormat.HLS,
    video: [{ codec: VideoCodec.H264, resolution: Resolution.RESOLUTION_1080P }],
    subtitleTracks: [{ operation: SubtitleOperation.GENERATE, language: "auto" }],
  }],
});

// Retro-caption a video you've already hosted: reference it by inputVideoId and
// request a single captions-only output (no video encode).
const job = await client.jobs.create({
  inputVideoId: "vid_a1b2c3d4e5f6g7",
  outputs: [{ subtitleTracks: [{ operation: SubtitleOperation.GENERATE }] }],
});

const done = await client.jobs.waitUntilDone(job.id, { timeoutMs: 30 * 60 * 1000 });
for (const result of done.subtitleResults) {
  console.log(result.language, result.autoGenerated, result.url);
}
for (const fee of done.fees) {
  // Captions on a video hosted with Transcodely are included: "captions" 0 "EUR"
  console.log(fee.feeType, fee.amount, fee.currency);
}
```

## Transcripts and insights

Every `generate` track also writes the transcript as `json`, `txt` and `md`.
Ask for the opt-in insights pass (summary, key points, chapters, questions,
terms, highlights) on the same track:

```ts
import { SubtitleOperation, TranscriptStyle, TranscriptFormat, InsightsStatus } from "@transcodely/sdk";

await client.jobs.create({
  inputVideoId: "vid_a1b2c3d4e5f6g7",
  outputs: [{
    subtitleTracks: [{
      operation: SubtitleOperation.GENERATE,
      transcript: { style: TranscriptStyle.CLEAN }, // default; LITERAL keeps fillers
      insights: { enabled: true, hint: "conference talk for developers" },
    }],
  }],
});

// On a hosted video each rendition carries a short-lived signedUrl, re-issued
// on every read, so fetch the video right before downloading.
const video = await client.videos.get("vid_a1b2c3d4e5f6g7");
const txt = video.textTracks
  .flatMap((t) => t.transcriptRenditions)
  .find((r) => r.format === TranscriptFormat.TXT);
if (txt?.signedUrl) {
  const transcript = await (await fetch(txt.signedUrl)).text();
  console.log(transcript);
}

for (const ins of video.insights) {
  if (ins.status === InsightsStatus.READY) {
    console.log(ins.summary, ins.keyPoints);
    for (const ch of ins.chapters) console.log(ch.startSeconds, ch.title);
  }
}

// Ready-to-paste JSON-LD, video-sitemap entry and HTML fragment for your own page.
const kit = await client.videos.getSeoMarkup({
  videoId: "vid_a1b2c3d4e5f6g7",
  watchUrl: "https://example.com/watch/42",
});
console.log(kit.jsonLd, kit.sitemapEntry, kit.htmlFragment);
```

Jobs carry the same data on `job.subtitleResults[i].transcriptRenditions` and
`job.insights`. The `job.insights.ready` and `job.insights.failed` webhook events
tell you when an insights pass finishes.

A hosted video that already has AI captions can get insights without
transcribing again (EUR 0.05 per video + EUR 0.005 per source minute, charged
only when ready):

```ts
// `language` is needed only when the video has several AI caption tracks.
const ins = await client.videos.generateInsights({ id: "vid_a1b2c3d4e5f6g7" });
console.log(ins.id, ins.status); // ins_..., InsightsStatus.PENDING
```

The entry also appears on `video.insights`. The `video.insights.ready` and
`video.insights.failed` webhook events carry the entry itself as a
`TranscriptInsights` in `event.data`.

## Highlight clips

A hosted video with ready insights can get short MP4 highlight clips cut
around the quotes insights picked (default up to 5 clips of 8 to 60 seconds,
padded 1.5 s each side). Each clip bills its rendered minutes at your encoding
rate, with no processing fee:

```ts
import { VideoHighlightStatus } from "@transcodely/sdk";

// `language` is needed only when the video has insights in several languages;
// every `config` field is optional.
const highlights = await client.videos.generateHighlights({
  id: "vid_a1b2c3d4e5f6g7",
  config: { maxCount: 3 },
});
for (const h of highlights) {
  console.log(h.id, h.startSeconds, h.endSeconds, h.status); // hl_..., VideoHighlightStatus.PENDING
}
```

Or ask for them at upload time with `highlights: { enabled: true }` next to
`autoInsights: true` (on `uploads.putFile`, `videos.createUpload`,
`videos.createFromUrl` and the multipart create). The clips appear on
`video.highlights`; once one is `VideoHighlightStatus.READY` it carries a
`playbackUrl` and a `posterUrl`. The `video.highlights.ready` and
`video.highlights.failed` webhook events fire once the whole set has finished
and carry the `Video` in `event.data`.

Each clip is rendered by an ordinary clip job, tagged with `transcodely_kind`,
`transcodely_highlight_id` and `transcodely_video_id` metadata. Metadata keys
starting with `transcodely_` are reserved for the platform: a job or ingest
rule that sets one is refused with `parameter_invalid` on `metadata.<key>`.

## Caption translation

A hosted video with AI captions can have them translated into other
languages without transcribing again. One captions-only job writes, per
target language, a caption track, its transcript renditions and (on HLS) a
caption rendition in the manifest; ready insights in the source language are
translated too unless `includeInsights` is `false`. Billed as the
`captions_translation` fee (EUR 0.02 per source minute per language, at least EUR 0.05 per language, delivered
languages only):

```ts
// `sourceLanguage` is needed only when the video has several AI caption tracks.
const res = await client.videos.translateCaptions({
  id: "vid_a1b2c3d4e5f6g7",
  targetLanguages: ["ger", "spa"], // ISO 639-2, up to 10
});
console.log(res.jobId, res.targetLanguages, res.estimatedFeeEur);
for (const f of res.inFlight) {
  console.log("already translating:", f.language, f.jobId); // not requested again
}
```

Or ask for it at upload time with `autoTranslations: ["ger"]` next to
`autoCaptions: true`, or on a captions job with `translations` on the
`generate` subtitle track. Translated tracks carry `translatedFrom` (the
source language); translated insights entries do too. Deployments without the
feature refuse it with `parameter_unsupported`.

## Guide page

A public or unlisted hosted video with ready insights or a generated
transcript can have a shareable guide page (player, insights and full
transcript). `video.guidePage` is the video's own setting
(`GuidePageSetting.DEFAULT` follows the app's `hostingConfig.guidePagesEnabled`;
`ON` / `OFF` pin it), `video.guidePageEnabled` is the resulting effective
value, and `video.guideUrl` is set only when the page would render:

```ts
import { GuidePageSetting } from "@transcodely/sdk";

const video = await client.videos.update({ id: "vid_a1b2c3d4e5f6g7", guidePage: GuidePageSetting.ON });
console.log(video.guidePageEnabled, video.guideUrl);
```

`guidePageEnabled` is absent (`undefined`) in `video.*` webhook payloads, which
do not resolve the app default: read `guidePage` there, or fetch the video for
the effective value and URL.

## Source retention

Original source files of hosted videos are temporary. Each one is deleted when
the app's retention window ends: 7 days after the video is ready by default, or
the app's `delete_source_after_days` (1 to 3650). Renditions and playback are
never affected. The video's `source_expires_at` says when its source will go,
and the `video.source_scheduled_for_deletion` webhook fires at least 72 hours
before.

To keep a source, retain it. A retained source is kept until you release it or
delete the video. It is billed as hosted storage at the standard storage rate
and appears on the invoice as "Retained source videos". Sources inside their
retention window are free.

```ts
// At creation (also on videos.createUpload, videos.createFromUrl and the multipart create).
const video = await client.uploads.putFile("./talk.mp4", { sourcePinned: true });

// Or later.
await client.videos.update({ id: video.id, sourcePinned: true });
```

`UsageSummary` reports retained sources as their own pair, `retainedSourceGbAvg`
and `retainedSourceCost`. `storageGbAvg` and `storageCost` cover the
deliverables only.

While a source is still stored, download the original file with a short-lived
link. It is a bearer link (anyone holding it can download until `expiresAt`, one
hour by default), so do not log it. A video whose source is gone, never lived in
Transcodely storage, or has not finished uploading rejects with
`PreconditionError`.

```ts
const { downloadUrl, expiresAt, sizeBytes } = await client.videos.getSourceDownloadUrl(video.id);
```

## Upload without processing

An upload is encoded for playback as soon as it completes. Pass
`processing: UploadProcessing.NONE` to store the file and encode nothing: the
video settles in status `"uploaded"`, is not playable, and is used as the input
of jobs you create yourself (`inputVideoId`). The options that shape the
automatic encode (`preset`, `autoCaptions`, `highlights`, ...) are refused
alongside it, and the content type must be `video/*`, `audio/*` or
`application/octet-stream`. The stored source follows the app's source
retention, capped at the platform's default (currently 7 days): it is deleted
after that unless you pin it (`sourcePinned`), and a pinned source is billed as
a retained source.

```ts
import { UploadProcessing } from "@transcodely/sdk";

const video = await client.uploads.putFile("./talk.mov", { processing: UploadProcessing.NONE });
// video.status === "uploaded"
```

## Download an output file

`jobs.getOutputDownloadUrl` returns a link, valid for one hour by default, that
downloads one completed single-file output (mp4, webm, mov, mkv) of a job writing to Transcodely
storage. It is a bearer link: do not log or share it. A refusal is a
`PreconditionError` whose `code` is `output_not_completed`,
`output_not_single_file` (HLS, DASH and adaptive outputs are many files),
`output_not_managed` (the job writes to your own storage) or `output_deleted`.

```ts
const { downloadUrl, filename, expiresAt } = await client.jobs.getOutputDownloadUrl(job.id, job.outputs[0].id);
```

## Video expiry

`expiresAt` deletes the whole video at, or within about an hour after, that time
(source, renditions and every
file jobs wrote for it in Transcodely storage), exactly as `videos.delete`
would, including the `video.deleted` webhook. Outputs written to your own
storage are never touched. It must be between one hour and 3650 days ahead. Set
it on `uploads.putFile`, the upload requests or `videos.createFromUrl`, and
change or clear it with `videos.update`:

```ts
const video = await client.uploads.putFile("./talk.mp4", {
  expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
});

await client.videos.update({ id: video.id, clearExpiresAt: true });
```

## Play a video

The hosted player is an iframe on `https://play.transcodely.com/v/<video id>`.
`@transcodely/sdk/player` and `@transcodely/sdk/react` embed it and control it
from your page: promise-returning methods (`play`, `pause`, `seek`,
`getCurrentTime`, `getPercentPlayed`, …) and typed events (`ready`, `play`,
`pause`, `ended`, `seeked`, `timeupdate`, `progress`, `completed`, `error`).
They speak the same message protocol as the `player.v1.js` script, with the
same method and event names, and need no extra script. Both are browser-only
at runtime but safe to import on a server; neither adds a dependency.

**Where a URL may point.** A `src` or `origin` must be an `https` URL (`http`
only on `localhost`); anything else (`javascript:`, `data:`, a relative or
protocol-relative URL) is refused and nothing loads. A token is only ever sent
to `https://play.transcodely.com` or to the `origin` you set yourself, never to
another host named by a `src`: a `src` on another host with a token is refused.
A `src` or `origin` with a user name or password in it (`https://user:pass@…`)
is refused too.

Treat `origin` (the `origin` attribute on `<transcodely-player>`) as exactly as
trusted as `tokenUrl` / `token-url`: the token is fetched from one and sent to
the other, so whoever can set either can receive a viewer's playback token. Set
both from your own code or templates, never from URL parameters or other page
input.

A private video, or viewer progress, needs a playback token (see
[Protected playback](#protected-playback)). Mint it on your server; never put a
signing secret in the browser. Give the player a `tokenUrl` on your own site
and it fetches a token before loading, and a fresh one when the token expires
(resuming where the viewer was):

```ts
// Your server, e.g. a Next.js route handler at /api/playback-token.
import { signPlaybackToken } from "@transcodely/sdk";

export async function GET(request: Request) {
  const user = await currentUser(request); // your own auth; check they may watch it
  const videoId = new URL(request.url).searchParams.get("video")!;
  const token = signPlaybackToken({
    keyId: process.env.TRANSCODELY_PLAYBACK_KEY_ID!,
    secret: process.env.TRANSCODELY_PLAYBACK_SECRET!,
    videoId,
    viewerId: user.id,
  });
  return Response.json({ token }); // or the bare token as text/plain
}
```

### React

```tsx
"use client";
import { useRef } from "react";
import { TranscodelyPlayer, type TranscodelyPlayerHandle } from "@transcodely/sdk/react";

export function Lesson({ videoId }: { videoId: string }) {
  const player = useRef<TranscodelyPlayerHandle>(null);
  return (
    <>
      <TranscodelyPlayer
        ref={player}
        videoId={videoId}
        tokenUrl={`/api/playback-token?video=${videoId}`}
        onProgress={({ seconds, percent }) => console.log(seconds, percent)}
        onCompleted={({ previously }) => {
          if (!previously) markLessonDone(videoId);
        }}
        onError={({ code }) => console.warn(code)}
      />
      <button onClick={() => player.current?.seek(90)}>Jump to 1:30</button>
    </>
  );
}
```

Props: `videoId` or `src` (a full player URL such as `video.embedUrl`),
`token` / `tokenUrl` / `getToken`, `autoplay` (always starts muted: browsers
allow nothing else), `muted`, `loop`, `start` (seconds), `completeAt` (0.1 to
1.0, the browser's `completed` threshold), `title`, `className`, `style`, and
the `on…` events. With `token` or no token the iframe `src` is rendered on the
server; with `tokenUrl` or `getToken` it is set after mount.
`useTranscodelyPlayer(iframeRef, events)` attaches the same client to an
iframe you render yourself. The component is a client component (`"use client"`).

### Plain HTML

```html
<transcodely-player video-id="vid_a1b2c3d4e5f6g7" token-url="/api/playback-token?video=vid_a1b2c3d4e5f6g7"></transcodely-player>
<button id="jump">Jump to 1:30</button>

<script type="module">
  // Bundled with your app (Vite, webpack, esbuild): defines <transcodely-player>.
  import "@transcodely/sdk/player/element";

  const el = document.querySelector("transcodely-player");
  el.addEventListener("completed", (e) => console.log("played", e.detail.percent));
  document.querySelector("#jump").onclick = () => el.seek(90);
</script>
```

The element ships as a module for your bundler. On a page with no build step,
load the hosted `https://play.transcodely.com/player.v1.js` script instead (see
the course progress guide in the docs); it drives the same iframe.

Attributes: `video-id` or `src`, `token`, `token-url`, `autoplay`, `muted`,
`loop`, `start`, `complete-at`, `origin`, `title`; set `el.getToken = async () => …` as a
property for anything else. Events arrive as DOM events with the payload in
`event.detail`. `import { register } from "@transcodely/sdk/player"` defines
the element only when you call `register()`, under another tag if you like.

### Vue

```vue
<!-- vite.config.ts: vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === "transcodely-player" } } }) -->
<script setup lang="ts">
import "@transcodely/sdk/player/element";
defineProps<{ videoId: string }>();
const onCompleted = (e: CustomEvent<{ percent: number }>) => console.log(e.detail.percent);
</script>

<template>
  <transcodely-player :video-id="videoId" :token-url="`/api/playback-token?video=${videoId}`" @completed="onCompleted" />
</template>
```

### Svelte

```svelte
<script lang="ts">
  import "@transcodely/sdk/player/element";
  export let videoId: string;
</script>

<transcodely-player
  video-id={videoId}
  token-url={`/api/playback-token?video=${videoId}`}
  on:completed={(e) => console.log(e.detail.percent)}
/>
```

### Without the element

```ts
import { Player, playerUrl } from "@transcodely/sdk/player";

const iframe = document.querySelector("iframe")!;
iframe.src = playerUrl({ videoId: "vid_a1b2c3d4e5f6g7", token, start: 30 });
const player = new Player(iframe);
player.on("completed", ({ percent, threshold }) => console.log(percent, threshold));
await player.ready();
await player.play(); // rejects with name "PlayRejected" if the browser blocks sound
```

Every method waits for the player to be ready and gives up after 10 seconds
(`name: "TimeoutError"`, or `timeoutMs` in the options); after `destroy()`
calls reject with `DestroyedError`. `seek(seconds)` is `setCurrentTime` under
the name the element and the React handle use. A second `new Player(iframe)`
returns the first instance and ignores its options; `destroy()` it first to
attach again with other ones.
Two players on one page stay independent: each accepts messages only from its
own iframe and the player's origin. Events sent before the client attached are
not replayed. In `timeupdate`, `percent` is `seconds / duration`; in the other
events it is the share of the video actually played.

## Protected playback

A playback token lets one viewer watch one video in the hosted player,
including a private video. It is signed with one of the app's playback signing
keys: mint it through the API, or sign it on your own server with no network
call. Pass it to the player page as `?token=`.

### Signing keys

```ts
const { key, secret } = await client.playbackSigningKeys.create({ name: "WordPress site" });
// `secret` (pss_…) is shown ONCE, here. Store it with `key.id` (psk_…) now:
// it can never be read again.

const keys = await client.playbackSigningKeys.list(); // newest first; secretHint only, never the secret

// Rotate: a NEW key (new id, new secret); the old one keeps verifying for
// expirePreviousIn seconds (default 86400). 0 revokes every token it signed.
const rotated = await client.playbackSigningKeys.rotate({ id: key!.id, expirePreviousIn: 86400 });
console.log(rotated.key!.id, rotated.previous!.status); // new id, "expiring"; rotated.secret is shown once too

await client.playbackSigningKeys.delete(rotated.previous!.id); // expires now
```

At most 5 keys that have not expired per app. `create` and `rotate` are not
retried automatically: a retry could not bring back a lost secret. On a network
error or a 5xx from either, `list` the keys to see whether the call went through.

### Mint a token with the API

```ts
const { token, playerUrl, expiresAt } = await client.videos.createPlaybackToken({
  videoId: "vid_a1b2c3d4e5f6g7",
  viewerId: "user_8841", // your own opaque id; enables viewer progress
  expiresIn: 14400, // seconds, 60 to 86400; default 14400
  overlayText: "ana@example.com", // drawn over the video, 1 to 80 characters
  maxResolution: "1080p",
});
// playerUrl is ready to use as an iframe src. Call this from your server only.
```

### Sign a token locally

```ts
import { signPlaybackToken } from "@transcodely/sdk";

const token = signPlaybackToken({
  keyId: process.env.TRANSCODELY_PLAYBACK_KEY_ID!, // psk_…
  secret: process.env.TRANSCODELY_PLAYBACK_SECRET!, // pss_…, used as-is
  videoId: "vid_a1b2c3d4e5f6g7",
  viewerId: "user_8841",
  overlayText: "ana@example.com",
  maxResolution: "1080p",
  completeAt: 0.9, // share of the video that completes the viewer's record
});
const src = `https://play.transcodely.com/v/vid_a1b2c3d4e5f6g7?token=${encodeURIComponent(token)}`;
```

`signPlaybackToken` produces the same bytes the API would sign. It enforces the
API's limits locally (`expiresIn` 60 to 86400, viewer id 1 to 128 characters
and at most 512 bytes JSON-encoded with no control characters, overlay 1 to 80
characters, `completeAt` 0.1 to 1.0) and throws `InvalidRequestError` naming
the field; its errors never contain the secret. It uses `node:crypto`, like
webhook verification. Tokens are not stored and cannot be revoked one by one:
rotate the key. The claims are signed, not encrypted, so keep the viewer id
opaque and treat the overlay text as visible.

### Allowed embed domains

```ts
// Only these sites may frame the app's player (up to 20; "*." for subdomains).
await client.apps.updateHostingConfig({
  id: "app_k1l2m3n4o5",
  hostingConfig: { allowedEmbedDomains: ["example.com", "*.example.com"] },
});

// An empty list leaves the setting unchanged; clear it explicitly.
await client.apps.updateHostingConfig({ id: "app_k1l2m3n4o5", clearAllowedEmbedDomains: true });
```

`hostingConfig.corsAllowedOrigins` works the same way, and
`clearCorsAllowedOrigins: true` empties it so only the player's own origin may
fetch from the CDN.

## Viewer progress

The hosted player records how much of a video each viewer played, for pages
opened with a token that carries a `viewerId`.

```ts
import { ProgressExportStatus } from "@transcodely/sdk";

const p = await client.videos.getViewerProgress({ videoId: "vid_a1b2c3d4e5f6g7", viewerId: "user_8841" });
console.log(p.positionSeconds, p.playedSeconds, p.percentPlayed, p.completed);

// One viewer's records, every viewer of a video (videoId), or of a course (tag).
for await (const r of client.videos.listViewerProgress({ tag: "course-1", completed: true }).autoPage()) {
  console.log(r.viewerId, r.videoId, r.percentPlayed);
}

// Erasure request: every record of one viewer in the app.
const { deletedCount } = await client.videos.deleteViewerData({ viewerId: "user_8841" });

// Course roll-up: viewers and completions per video.
const summary = await client.videos.summarizeViewerProgress({ tag: "course-1" });
console.log(summary.viewerCount, summary.viewersCompletedAll);

// CSV export, built in the background (at most 5 per app per hour).
let exp = await client.videos.createProgressExport({ tag: "course-1" });
while (exp.status === ProgressExportStatus.PENDING) {
  await new Promise((r) => setTimeout(r, 2000));
  exp = await client.videos.getProgressExport(exp.id);
}
console.log(exp.downloadUrl); // valid for one hour; treat it like a password
```

`video.viewer.completed` fires once per viewer and video when the record first
reaches its completion threshold; its `data` is the `ViewerProgress` record.
Progress counts what was played; it does not measure attention.

## Free tier limits

`client.apps.getEffectiveLimits(appId)` returns what a new job or video on the
app may ask for right now (`maxOutputDurationSeconds`, `allowedQualityTiers`,
`freeTier`). On the free tier, a hosted video longer than the limit is
processed up to that length and carries `video.truncation`
(`sourceDurationSeconds`, `encodedDurationSeconds`, `reason`).

```ts
const video = await client.videos.get("vid_a1b2c3d4e5f6g7");
if (video.truncation) {
  console.log(`encoded ${video.truncation.encodedDurationSeconds}s of ${video.truncation.sourceDurationSeconds}s`);
}
```

## Vimeo import: not available yet

The SDK carries the Vimeo import types and `client.imports.preview`,
`updateSourceCredentials` and `exportMapping`, but Vimeo import is **not
available yet**: the API refuses a Vimeo source with `parameter_unsupported`
("Vimeo import is not available yet."). `exportMapping` works for URL imports.

## Authentication

Pass your API key in the constructor:

```ts
const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });
```

## Resources

```ts
client.jobs            // create / get / list / cancel / confirm / watch / getOutputDownloadUrl
client.uploads         // putFile — the whole create / PUT / complete upload, for a path, Blob or stream
client.videos          // upload RPCs, multipart, createFromUrl, get / list / update / delete / watch / getStats / listTopVideos / getSeoMarkup / generateInsights / generateHighlights / translateCaptions / createPlaybackToken / getViewerProgress / listViewerProgress / deleteViewerData / summarizeViewerProgress / createProgressExport / getProgressExport / getSourceDownloadUrl / getPlaybackSeries
client.playbackSigningKeys // create / list / rotate / delete
client.imports         // create / addItems / get / list / start / update / pause / resume / cancel / listItems / exportMapping (preview, updateSourceCredentials: Vimeo, not available yet)
client.presets         // create / get / getBySlug / list / update / duplicate / archive
client.origins         // create / get / list / update / validate / archive
client.ingestRules     // create / get / list / update / delete / listEvents / test / replayEvent
client.apps            // create / get / getEffectiveLimits / list / update / archive / enableHosting / updateHostingConfig / getSpend / getPricing
client.apiKeys         // create / get / list / revoke (an API key cannot create keys and can revoke only itself)
client.organizations   // get / update / checkSlug; create / list need a dashboard session
client.memberships     // list / get / updateRole / remove
client.users           // list; getMe / get / updateMe need a dashboard session
client.health          // check
client.billing         // dashboard session + organizationId only: listInvoices / retrieve / retrieveProfile / createBillingSession (portal `session` or setup `checkout`) / budgets / outstanding balance
```

Every enum in the API schema is exported by name from the package root, so you
can branch on one without reaching into the generated code:

```ts
import { HealthStatus } from "@transcodely/sdk";

const health = await client.health.check();
for (const component of health.components) {
  if (component.status !== HealthStatus.HEALTHY) {
    console.warn(component.name, component.message);
  }
}
```

## Your prices

`client.apps.getPricing()` lists every chargeable item with the EUR rate your app
pays, whether your account has a custom rate for it, and the public list price.
Omit the app id to price the API key's own app.

```ts
const pricing = await client.apps.getPricing();
for (const entry of pricing.entries) {
  if (entry.basePrice !== undefined) {
    console.log(`${entry.groupLabel} / ${entry.label}: ${entry.basePrice} ${pricing.currency} (${entry.unit})`, entry.custom ? "custom" : "");
  }
  if (entry.multiplier !== undefined) {
    console.log(`${entry.groupLabel} / ${entry.label}: x${entry.multiplier}`, entry.custom ? "custom" : "");
  }
}
```

Prices are fixed when a job is created, so a price change applies to jobs created after it.

## Origins

An origin tells Transcodely where to read source media from and where to write outputs. Every origin belongs to a single provider; pass exactly one provider-config field (`s3`, `gcs`, `http`, or `r2`) on create.

### Create an S3 origin

```ts
import { Transcodely, OriginPermission } from "@transcodely/sdk";

const origin = await client.origins.create({
  name: "Production S3",
  permissions: [OriginPermission.READ, OriginPermission.WRITE],
  s3: {
    bucket: "my-bucket",
    region: "us-east-1",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY!,
      secretAccessKey: process.env.S3_SECRET_KEY!,
    },
    // endpoint: "https://s3.custom.example.com", // for MinIO, Wasabi, etc.
  },
});
```

### Create a GCS origin

```ts
import { Transcodely, OriginPermission } from "@transcodely/sdk";

const origin = await client.origins.create({
  name: "Production GCS",
  permissions: [OriginPermission.READ, OriginPermission.WRITE],
  gcs: {
    bucket: "my-gcs-bucket",
    credentials: {
      serviceAccountJson: process.env.GCS_SERVICE_ACCOUNT_JSON!,
    },
  },
});
```

### Create an HTTP origin

```ts
import { Transcodely, OriginPermission } from "@transcodely/sdk";

const origin = await client.origins.create({
  name: "Public CDN",
  permissions: [OriginPermission.READ], // HTTP origins are read-only
  http: {
    baseUrl: "https://media.example.com",
    credentials: {
      headers: { Authorization: `Bearer ${process.env.MEDIA_TOKEN!}` },
    },
  },
});
```

### Create an R2 origin

R2 supports two forms. With `accountId` (32-char hex) the endpoint is derived for you, optionally with a data-residency jurisdiction:

```ts
import { Transcodely, OriginPermission, R2Jurisdiction } from "@transcodely/sdk";

const origin = await client.origins.create({
  name: "Production R2",
  permissions: [OriginPermission.READ, OriginPermission.WRITE],
  r2: {
    bucket: "media",
    accountId: process.env.R2_ACCOUNT_ID!,
    jurisdiction: R2Jurisdiction.DEFAULT, // or .EU, .FEDRAMP
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY!,
      secretAccessKey: process.env.R2_SECRET_KEY!,
    },
  },
});
```

Or, with an explicit S3 API `endpoint` (for a jurisdiction not yet enumerated). A public custom domain bound to the bucket does not work here:

```ts
r2: {
  bucket: "media",
  endpoint: "https://<ACCOUNT_ID>.r2.cloudflarestorage.com",
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY!,
    secretAccessKey: process.env.R2_SECRET_KEY!,
  },
},
```

Provide either `accountId` or `endpoint`, never both. `jurisdiction` only applies when `accountId` is set.

## Ingest rules

An ingest rule is a standing instruction on one readable origin: *when an object
matching these filters lands, create this job for it*. Your storage provider
posts its object-created events to the rule's endpoint, and no server of yours
is in the path. Amazon S3 via SNS, Google Cloud Storage via a Pub/Sub push
subscription, Supabase Storage via a database webhook, and a generic shape for
anything else are all recognised from the payload.

```ts
import { JobPriority } from "@transcodely/sdk";

const { rule, secret } = await client.ingestRules.create({
  originId: "ori_a1b2c3d4e5f6",
  name: "Watch uploads/",
  filters: {
    prefix: "uploads/",
    suffixes: [".mp4", ".mov"],
    minBytes: 1024n, // ignore the zero-byte placeholder some clients write first
  },
  action: {
    outputs: [{ preset: "h264_film_1080p_standard" }],
    managed: true, // host and deliver the result; set outputOriginId for your own bucket
    priority: JobPriority.STANDARD,
  },
});

console.log("point your bucket notifications at", rule!.endpointUrl);
console.log("secret (shown once):", secret);
```

`secret` is the **only** time the inbound secret is readable — store it wherever
the event sender will read it from. A later `get` returns just `secretPrefix`
and `secretHint`. Lost it? `update` with `rotateSecret: true` issues a new one,
and the previous one keeps working for 24 hours so the sender can be changed
without dropping an event.

Every delivery is recorded, whether or not it became a job:

```ts
for await (const event of client.ingestRules
  .listEvents({ ruleId: rule!.id })
  .autoPage()) {
  console.log(event.id, event.source, event.objectKey, event.status, event.reason);
}
```

A `SKIPPED` event names why in `reason` — `filter_prefix`, `filter_suffix`,
`filter_content_type`, `filter_size`, `bucket_mismatch`, `rule_disabled`,
`duplicate`, or `reserved_object` (the file Transcodely writes to validate an
origin). A `FAILED` one carries the API error code that refused the job,
such as `limit_exceeded`.

Deduplication is permanent: an object is identified by (rule, bucket, key,
etag), so re-sending the event or re-uploading the same bytes produces nothing.
To give an object another pass — one that arrived while the rule was paused, or
was refused while the account was over its cap — replay it:

```ts
import { StorageEventStatus } from "@transcodely/sdk";

const replayed = await client.ingestRules.replayEvent("sev_a1b2c3d4e5f6g7");
console.log(replayed.id, "is back in", StorageEventStatus[replayed.status]);
```

Only `SKIPPED` and `FAILED` events can be replayed. When an `update` switches a
paused rule back on, the response reports how large that backlog is in
`eventsSkippedWhileDisabled`.

Before wiring the provider up, dry-run a key against the rule with
`client.ingestRules.test(...)`: it reports whether the filters match and, when
they do, the exact job request the rule would submit. Nothing is stored.

## Webhooks

Transcodely signs every webhook delivery with HMAC-SHA-256 using your endpoint's `whsec_…` secret. Verify the signature before trusting the body — `client.webhooks.constructEvent` validates the signature, parses the envelope, and returns a typed event:

```ts
import express from "express";
import { Transcodely, WebhookSignatureError, WebhookTimestampError } from "@transcodely/sdk";

const client = new Transcodely({ apiKey: process.env.TRANSCODELY_API_KEY! });
const app = express();

app.post(
  "/webhooks/transcodely",
  express.raw({ type: "application/json" }),
  (req, res) => {
    try {
      const event = client.webhooks.constructEvent(
        req.body,
        req.header("transcodely-signature")!,
        process.env.WEBHOOK_SECRET!,
      );

      // `isKnownEvent` narrows `event` to the events this SDK types precisely,
      // so inside the switch `event.data` is the exact resource — no casts.
      if (client.webhooks.isKnownEvent(event)) {
        switch (event.type) {
          case "job.succeeded":
            console.log("Job done:", event.data.id); // event.data is a fully-typed Job
            break;
          case "video.uploaded":
            console.log("Video uploaded:", event.data.id); // event.data is a Video
            break;
          // ...handle the other known types you care about
        }
      } else {
        // Forward-compat: an event type added to the API after this SDK
        // release still verifies and parses; `event.data` is raw `unknown`.
        console.log("Unhandled future type:", event.type);
      }
      res.sendStatus(200);
    } catch (err) {
      if (err instanceof WebhookSignatureError || err instanceof WebhookTimestampError) {
        res.sendStatus(400);
        return;
      }
      throw err;
    }
  },
);
```

The signed payload is the **raw HTTP body** — use `express.raw()` (or the equivalent in your framework) to receive a `Buffer`, never `express.json()`.

#### Narrowing the event

`constructEvent` (and `client.events.retrieve` / `.list`) return a `WebhookEvent`: the closed, precisely-typed `KnownWebhookEvent` union **plus** an open `UnknownWebhookEvent` arm (`type: string; data: unknown`) so a payload for an event type added after this SDK release still verifies and parses instead of being dropped. That open arm means a bare `switch (event.type)` can't narrow `event.data` on its own — funnel through one of two guards first:

- **`isKnownEvent(event)`** narrows to `KnownWebhookEvent`, re-enabling a `switch (event.type)` where every `case` narrows `event.data` to the right resource (and TypeScript flags a `case` you left out if you keep the switch exhaustive). The `else` branch is your forward-compat handler.
- **`isEventType(event, "job.succeeded")`** narrows to a single event type — ideal for a receiver that only cares about one or two:

```ts
if (client.webhooks.isEventType(event, "output.ready")) {
  console.log(event.data.outputUrl); // event.data is a fully-typed JobOutput
}
```

Both are also exported standalone (`import { isKnownEvent, isEventType } from "@transcodely/sdk"`) for code that doesn't hold a client. `WebhookEvent`, `KnownWebhookEvent`, and `UnknownWebhookEvent` are all exported for annotating your own handler signatures.

Every event carries a `request` object. Events emitted **inside** an API request scope (e.g. `job.created`, from your `jobs.create` call) set `request.id` to the originating `req_*` ID. Events emitted **outside** a request scope — every worker-driven `job.*` / `output.*` event (`job.succeeded`, `job.failed`, `job.progress`, `output.ready`, …) — set `request.id` to `null`. `job.canceled` carries the `req_*` ID of the `jobs.cancel` call when you canceled the job through the API, and `null` when the worker reported it. `request.idempotencyKey` is reserved and currently always `null`.

`constructEvent` accepts `request.id: null` from **v0.1.3** onward. v0.1.2 and earlier rejected such deliveries with a `WebhookPayloadError` — upgrade if you validate worker-driven events.

### Multi-secret rotation

Pass an array to verify against both your previous and current secrets during a rotation window:

```ts
client.webhooks.constructEvent(body, sig, [process.env.PREVIOUS_SECRET!, process.env.CURRENT_SECRET!]);
```

### Manage endpoints

```ts
const endpoint = await client.webhookEndpoints.create({
  appId: "app_xyz",
  url: "https://example.com/webhooks/transcodely",
  enabledEvents: ["job.succeeded", "job.failed", "video.uploaded"],
});
console.log("Store this:", endpoint.secret); // only present on create + rotate

const rotated = await client.webhookEndpoints.rotateSecret(endpoint.id);
console.log("New secret:", rotated.secret);

for await (const ep of client.webhookEndpoints.list({ appId: "app_xyz" }).autoPage()) {
  console.log(ep.id, ep.url);
}

await client.webhookEndpoints.sendTest(endpoint.id, "job.succeeded");
```

### Replay an event

```ts
// Fetch a stored event (same shape as constructEvent returns)
const event = await client.events.retrieve("evt_…");
console.log(event.type, event.data);

// Requeue delivery — defaults to every subscribed endpoint, or pass
// `endpointIds` to target a subset.
await client.events.resend("evt_…");
```

## Errors

All SDK errors extend `TranscodelyError`:

```ts
import { TranscodelyError, InvalidRequestError, RateLimitError } from "@transcodely/sdk";

try {
  await client.jobs.create(params);
} catch (err) {
  if (err instanceof InvalidRequestError) {
    for (const v of err.errors) console.warn(`${v.field}: ${v.description}`);
  } else if (err instanceof RateLimitError) {
    await new Promise((r) => setTimeout(r, err.retryAfterMs ?? 1000));
  } else if (err instanceof TranscodelyError) {
    console.error(err.code, err.message, err.requestId);
  } else {
    throw err;
  }
}
```

Every validation refusal, whether the request schema, a codec check or a feature
rule caught it, comes back as an `InvalidRequestError` listing every bad field
at once. Each violation's `description` starts with that field's error code in
brackets, for example `[parameter_out_of_range] value must be ...`, and `code`
holds the error type, such as `validation_error`, `invalid_request_error`,
`codec_error` or `feature_error`. A refusal that names no field has an empty
`errors` list, and `code` holds the API's own error code, such as
`preset_not_found`. `type` holds the Connect code, `invalid_argument`.

The hierarchy:

| Class | Status | When |
|---|---|---|
| `APIConnectionError` | — | Network / DNS / TLS failure |
| `APIError` | 5xx | Server-side error |
| `AuthenticationError` | 401 | Bad / missing / revoked key |
| `PermissionError` | 403 | Authenticated but forbidden |
| `NotFoundError` | 404 | Resource doesn't exist |
| `ConflictError` | 409 | Idempotency conflict, slug taken |
| `IdempotentReplayError` | 409 | A `ConflictError`: a retried write already succeeded and its answer was not kept; `resourceIds` names what it created |
| `RateLimitError` | 429 | Carries `retryAfterMs` |
| `InvalidRequestError` | 400 | Carries `errors` (`FieldViolation[]`) |
| `PreconditionError` | 400 (`failed_precondition`) | Wrong state (e.g. job not cancelable, `billing_past_due`) |

Every error carries `code`, `httpStatus` and `raw` for debugging, and `requestId` whenever the API answered (only a call that never reached it, an `APIConnectionError`, has none).

## Pagination

Every `list` method returns a `Page` you can either await for one page or auto-iterate. `.autoPage()` passes the server's cursor (`nextCursor`, or `nextPageToken` for videos and viewer progress) back exactly as received and stops when it comes back empty; treat cursors as opaque. A cursor the
server already returned in the same walk throws an `APIError` with code
`pagination_cursor_repeated` rather than fetching the same pages again. `videos.list()` asks for 20 videos per page unless you set `pageSize` (0 to 100, where 0 or unset means the default of 20). A `pagination.limit` of 0 likewise means the server's default:

```ts
// One page
const page = await client.jobs.list({ pagination: { limit: 50 } });
console.log(page.items, page.nextCursor);

// All items, automatically across pages
for await (const job of client.jobs.list({ pagination: { limit: 50 } }).autoPage()) {
  console.log(job.id);
}
```

Narrow and sort videos with `query`, `tags`, `visibility` and `orderBy`. A page
token is only valid with the filters and order it was issued for:

```ts
import { VideoListOrder } from "@transcodely/sdk";

const page = await client.videos.list({
  query: "intro",
  tags: ["course-1"],
  visibility: "public",
  orderBy: VideoListOrder.TITLE_ASC,
});
```

Jobs take `inputVideoId` to list only the work done on one hosted video
(captions, translations, insights, highlight clips, re-encodes):

```ts
const jobs = await client.jobs.list({ inputVideoId: "vid_a1b2c3d4e5f6g7" });
```

## Idempotency

`jobs.create` takes an `idempotencyKey` field. A second `create` with the same
key returns the job the first one created instead of creating another, so for
retries across processes (a queue worker that may run twice) pass your own:

```ts
await client.jobs.create({
  inputUrl: "...",
  outputs: [...],
  idempotencyKey: "create-job-for-asset-12345",
});
```

Without one, the SDK generates a key per call.

Every write method also sends an `Idempotency-Key` header, generated per call
(or `opts.idempotencyKey`) and reused on the SDK's own retries, so a retry never
runs the write twice. A retry whose first attempt landed (same key, same
request, same API key) gets:

- from API 5.53.1, the first attempt's response, replayed;
  `client.lastResponse.idempotentReplayed` is `true` for it. A response that
  held a secret, a token or a signed URL is never stored, so its retry gets an
  `IdempotentReplayError` (a `ConflictError`, `already_exists`) whose
  `resourceIds` names what the first attempt created, camelCased like every
  wire field in this SDK (the API's `video-id` / `upload-id` metadata become
  `{ videoId: "vid_…", uploadId: "…" }`); `uploads.putFile` turns that into
  `UploadAlreadyCreatedError`;
- from older API versions, a `ConflictError` (`already_exists`) with no ids.

On a conflict, re-fetch the resource. The same key with a different request
body is always a `ConflictError`.

In a browser calling the API directly, the API's CORS policy lets the page read
only the `Idempotent-Replayed` and `X-Request-Id` response headers, not the
`idempotent-replay`, `video-id` or `upload-id` metadata. There, a refused
replay is a plain `ConflictError` with no ids, and `idempotentReplayed` still
works. For `jobs.create`, calling it again with the
same `idempotencyKey` field returns the job. Reads (`get*`, `list*`, `summarizeViewerProgress`, `imports.preview`,
`imports.exportMapping`) carry no key, and neither does
`videos.createPlaybackToken` (a retry just mints a fresh token).
`playbackSigningKeys.create` and `rotate` are not retried at all unless you
pass `maxRetries`, because their one-time secret cannot be returned again.

## Wait for a job or a video

```ts
import { JobFailedError, VideoFailedError, WaitTimeoutError } from "@transcodely/sdk";

const job = await client.jobs.waitUntilDone(jobId, { timeoutMs: 30 * 60 * 1000 });
const video = await client.videos.waitUntilReady(videoId, { signal: AbortSignal.timeout(600_000) });
```

`jobs.waitUntilDone` resolves with the job once it is `completed` and rejects
with `JobFailedError` when it ends `failed`, `canceled` or `partial`
(`err.job` is the job, `err.code` its `errorCode`). A job awaiting
confirmation keeps waiting until you `confirm` it. `videos.waitUntilReady`
resolves once the video is `ready` and rejects with `VideoFailedError` when
it is `error`, `archived`, `deleted` or `uploaded` (an upload made with
processing `NONE`, which is never encoded) (`err.message` is the video's
`errorMessage`, `err.video` the video).

Both follow the Watch stream and fall back to polling `get` every
`pollIntervalMs` (default 3000) when the stream cannot be used. While polling,
an error from `get` (after the client's own retries) rejects the wait with that
error. There is no default timeout: without `timeoutMs` or a `signal` they wait
as long as it takes, so pass one. `timeoutMs` rejects with `WaitTimeoutError`,
and an aborted `signal` rejects with its reason. Neither cancels anything when
it gives up.

## Streaming watch

```ts
const ac = new AbortController();
setTimeout(() => ac.abort(), 10 * 60_000); // give up after 10 minutes

try {
  for await (const event of client.jobs.watch(job.id, { signal: ac.signal })) {
    console.log(event.event, event.job?.status, event.job?.progress);
  }
} catch (err) {
  if (!ac.signal.aborted) throw err; // aborting ends the loop with an error
}
```

A watch lasts until the job or video is finished; `timeoutMs` only bounds the wait for its first event. Breaking out of the loop closes the connection.

The SDK auto-reconnects when the connection is lost, also in the middle of a stream (Watch is read-only, so resumption is idempotent — every reconnect emits a fresh `SNAPSHOT` event). It gives up with an `APIConnectionError` after five attempts in a row that bring nothing new. A refusal the API sends inside the stream has the same error class an ordinary call gets, such as `NotFoundError`. Heartbeat events are filtered by default; pass `includeHeartbeats: true` to see them.

## Configuration

```ts
new Transcodely({
  apiKey: string,                          // required
  baseUrl?: string,                        // default: https://api.transcodely.com
  timeoutMs?: number,                      // per call, or until a watch's first event; default 30s
  maxRetries?: number,                     // default 3
  apiVersion?: string,                     // override the pinned API version
  defaultHeaders?: Record<string, string>, // sent on every request
  fetchImpl?: typeof fetch,                // for browser DI / testing
  logger?: (event: LogEvent) => void,      // structured request logger
});
```

## Request IDs

Every API response, successful or not, carries an `X-Request-Id` header
(`req_…`). The SDK keeps the latest one in `client.lastRequestId` (and in
`client.lastResponse.requestId`) and puts it on every error as `err.requestId`.
Treat it as an opaque string and quote it when you contact support. It is
`undefined` only when no answer arrived: before the first call, and on an
`APIConnectionError`.

`lastRequestId` and `lastResponse` describe whichever response arrived last,
so with calls running at the same time they can belong to another call. For a
per-call record, pass a `logger`: each `LogEvent` carries that call's
`requestId`, `status` and `idempotentReplayed`.

```ts
console.log(client.lastRequestId);
console.log(client.lastResponse); // { requestId, httpStatus, idempotentReplayed }

try { await client.jobs.create(...); }
catch (err) {
  if (err instanceof TranscodelyError) console.error("failed:", err.requestId ?? "(no request id)");
}
```

## Wire format

The SDK uses Connect-RPC over HTTP+JSON with snake_case field names and lowercase simplified enum values (e.g. `"pending"` instead of `"JOB_STATUS_PENDING"`). A custom codec handles the transformation transparently — the surface you write against is fully typed.

A few in-memory vs. on-the-wire representations are worth knowing:

- **64-bit integers** (byte sizes, millisecond durations — e.g. `sizeBytes`) are `bigint` in memory and serialize as decimal **strings** on the wire.
- **Enums** are numeric in memory. `toWireJson(message)`, exported from the package root, returns the API's own JSON with snake_case fields and lowercase enum names (`JobStatus.COMPLETED` becomes `"completed"`). `JSON.stringify(message)` gives camelCase fields and full names such as `"JOB_STATUS_COMPLETED"` instead.
- **`output_url` and thumbnail URL values are storage URLs** (e.g. `s3://bucket/key`, `gs://bucket/key`), not HTTP URLs — resolve them through your origin or CDN to fetch bytes.

### Measured output & input metadata

When an output completes, its `JobOutput` reports the real encoded geometry measured from the produced media — `width`, `height`, and `averageBitrateKbps`. For multi-variant outputs (ABR ladders) those aggregate the ladder, and `variantResults` (an `OutputVariantResult[]`, indexed like `variantPricing`) carries per-variant `width` / `height` / `averageBitrateKbps` / `sizeBytes`. Thumbnail results (`ThumbnailResult`) likewise carry their real rendered `width` / `height`.

On the input side, `VideoStreamInfo.rotation` exposes container rotation in degrees clockwise (`0` / `90` / `180` / `270`, absent when the stream has no rotation metadata), and `width` / `height` / `displayAspectRatio` are **display-oriented** — rotation is already applied, so they match what a player shows.

## Versioning

The SDK is versioned independently with semver, starting at `0.1.0`. Breaking changes are allowed on minor bumps until `1.0.0`. Each release pins a specific calendar-versioned API (`Transcodely.API_VERSION`) and sends `Transcodely-Version` on every request.

## License

[MIT](LICENSE).
