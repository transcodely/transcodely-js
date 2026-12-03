// The browser half: upload a video, wait for it, then play it privately.
"use client";

import { useEffect, useState } from "react";

import { TranscodelyPlayer, TranscodelyUploader } from "@transcodely/sdk/react";
import "@transcodely/sdk/react/styles.css";

type Stage = { at: "upload" } | { at: "processing"; videoId: string } | { at: "ready"; videoId: string } | { at: "failed"; message: string };

export default function UploadAndPlay() {
  const [stage, setStage] = useState<Stage>({ at: "upload" });

  useEffect(() => {
    if (stage.at !== "processing") return;
    let stop = false;
    (async () => {
      while (!stop) {
        const res = await fetch(`/api/videos/ready?video=${stage.videoId}`);
        if (!res.ok) return setStage({ at: "failed", message: `The server answered ${res.status}.` });
        const body = (await res.json()) as { status: string; message?: string };
        if (stop) return;
        if (body.status === "ready") return setStage({ at: "ready", videoId: stage.videoId });
        if (body.status === "failed") return setStage({ at: "failed", message: body.message ?? "Processing failed." });
      }
    })();
    return () => {
      stop = true;
    };
  }, [stage]);

  switch (stage.at) {
    case "upload":
      return (
        <TranscodelyUploader
          endpoint="/api/transcodely/upload"
          onSuccess={({ videoId }) => setStage({ at: "processing", videoId })}
        />
      );
    case "processing":
      return <p>Processing your video…</p>;
    case "ready":
      return (
        <TranscodelyPlayer
          videoId={stage.videoId}
          tokenUrl={`/api/playback-token?video=${stage.videoId}`}
          onCompleted={({ percent }) => console.log(`played ${Math.round(percent * 100)}%`)}
        />
      );
    case "failed":
      return <p role="alert">{stage.message}</p>;
  }
}
