import { afterEach, describe, expect, it, vi } from "vitest";

import { Job, JobStatus, WatchEventType, WatchJobResponse } from "../../src/gen/transcodely/v1/job_pb.js";
import { Video, WatchVideoResponse } from "../../src/gen/transcodely/v1/video_pb.js";
import {
  APIError,
  JobFailedError,
  NotFoundError,
  VideoFailedError,
  WaitTimeoutError,
} from "../../src/errors.js";
import { Jobs } from "../../src/resources/jobs.js";
import { Videos } from "../../src/resources/videos.js";
import { Transport } from "../../src/transport/transport.js";

afterEach(() => vi.useRealTimers());

const transport = () => new Transport({ apiKey: "tk_test", baseUrl: "https://example.invalid", maxRetries: 0 });
const job = (status: JobStatus, extra: Partial<Job> = {}) => new Job({ id: "job_a1b2c3d4e5f6", status, ...extra });
const video = (status: string, extra: Partial<Video> = {}) => new Video({ id: "vid_a1b2c3d4e5f6g7", status, ...extra });

/** A stream that yields `items` and then either ends or throws `end`. */
function stream<T>(items: T[], end?: Error): (...args: unknown[]) => AsyncIterable<T> {
  return () =>
    (async function* () {
      for (const item of items) yield item;
      if (end) throw end;
    })();
}

/** A stream that never yields, until its signal aborts. */
function hanging(...args: unknown[]): AsyncIterable<never> {
  const signal = (args[3] as { signal: AbortSignal }).signal;
  return (async function* () {
    await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  })();
}

const jobEvent = (j: Job, event = WatchEventType.PROGRESS) => new WatchJobResponse({ job: j, event });

describe("jobs.waitUntilDone", () => {
  it("resolves from the watch stream when the job completes", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(
      stream([jobEvent(job(JobStatus.PROCESSING), WatchEventType.SNAPSHOT), jobEvent(job(JobStatus.COMPLETED))]) as never,
    );
    const get = vi.spyOn(t, "unary");
    const done = await new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6");
    expect(done.status).toBe(JobStatus.COMPLETED);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    [JobStatus.FAILED, "The input file has no video stream.", "input_no_video"],
    [JobStatus.CANCELED, "Job job_a1b2c3d4e5f6 ended canceled", undefined],
    [JobStatus.PARTIAL, "Job job_a1b2c3d4e5f6 ended partial", undefined],
  ])("rejects with JobFailedError when the job ends %s", async (status, message, code) => {
    const t = transport();
    const failed = job(status, status === JobStatus.FAILED ? { errorMessage: message, errorCode: code } : {});
    vi.spyOn(t, "stream").mockImplementation(stream([jobEvent(failed)]) as never);
    const get = vi.spyOn(t, "unary");
    const err = await new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(JobFailedError);
    expect((err as JobFailedError).message).toBe(message);
    expect((err as JobFailedError).code).toBe(code);
    expect((err as JobFailedError).job.status).toBe(status);
    // A verdict is final: no fallback to polling.
    expect(get).not.toHaveBeenCalled();
  });

  it("falls back to polling when the stream fails, until the job completes", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(stream([], new APIError({ message: "no streams here" })) as never);
    const get = vi
      .spyOn(t, "unary")
      .mockResolvedValueOnce({ job: job(JobStatus.PROCESSING) } as never)
      .mockResolvedValueOnce({ job: job(JobStatus.COMPLETED) } as never);
    const done = await new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6", { pollIntervalMs: 1 });
    expect(done.status).toBe(JobStatus.COMPLETED);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("polls when the stream ends before a terminal state", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(stream([jobEvent(job(JobStatus.PROCESSING))]) as never);
    vi.spyOn(t, "unary").mockResolvedValue({ job: job(JobStatus.FAILED, { errorMessage: "x" }) } as never);
    await expect(new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6")).rejects.toBeInstanceOf(JobFailedError);
  });

  it("passes through an error from get, such as not found", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(stream([], new APIError({ message: "down" })) as never);
    vi.spyOn(t, "unary").mockRejectedValue(new NotFoundError({ message: "Job not found", code: "job_not_found" }));
    await expect(new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("gives up after timeoutMs with WaitTimeoutError, and stops the stream", async () => {
    vi.useFakeTimers();
    const t = transport();
    let streamSignal: AbortSignal | undefined;
    vi.spyOn(t, "stream").mockImplementation(((...args: unknown[]) => {
      streamSignal = (args[3] as { signal: AbortSignal }).signal;
      return hanging(...args);
    }) as never);
    const waiting = new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6", { timeoutMs: 1000 });
    const result = expect(waiting).rejects.toBeInstanceOf(WaitTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    expect(streamSignal?.aborted).toBe(true);
  });

  it("rejects with the caller's abort reason", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(hanging as never);
    const ac = new AbortController();
    const waiting = new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6", { signal: ac.signal });
    ac.abort(new Error("user left"));
    await expect(waiting).rejects.toThrow("user left");
    const pre = new AbortController();
    pre.abort(new Error("already"));
    await expect(new Jobs(t).waitUntilDone("job_a1b2c3d4e5f6", { signal: pre.signal })).rejects.toThrow("already");
  });
});

describe("videos.waitUntilReady", () => {
  const event = (v: Video, eventType = "status_change") => new WatchVideoResponse({ video: v, eventType });

  it("resolves when the video is ready", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(
      stream([event(video("processing"), "snapshot"), event(video("ready"), "completed")]) as never,
    );
    expect((await new Videos(t).waitUntilReady("vid_a1b2c3d4e5f6g7")).status).toBe("ready");
  });

  it("resolves at once for a video already ready (the snapshot)", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(stream([event(video("ready"), "snapshot")]) as never);
    expect((await new Videos(t).waitUntilReady("vid_a1b2c3d4e5f6g7")).status).toBe("ready");
  });

  it.each(["error", "archived", "deleted"])("rejects with VideoFailedError when the video is %s", async (status) => {
    const t = transport();
    const v = video(status, status === "error" ? { errorMessage: "The source file could not be decoded." } : {});
    vi.spyOn(t, "stream").mockImplementation(stream([event(v)]) as never);
    const err = await new Videos(t).waitUntilReady("vid_a1b2c3d4e5f6g7").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VideoFailedError);
    expect((err as VideoFailedError).video.status).toBe(status);
    expect((err as VideoFailedError).message).toBe(
      status === "error" ? "The source file could not be decoded." : `Video vid_a1b2c3d4e5f6g7 is ${status}`,
    );
  });

  it("rejects with VideoFailedError for an upload made with processing none (status uploaded)", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(stream([event(video("uploaded"), "snapshot")]) as never);
    const err = await new Videos(t).waitUntilReady("vid_a1b2c3d4e5f6g7").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VideoFailedError);
    expect((err as VideoFailedError).video.status).toBe("uploaded");
    expect((err as VideoFailedError).message).toBe(
      "Video vid_a1b2c3d4e5f6g7 was uploaded with processing none and will not become ready",
    );
  });

  it("polls when the stream cannot be used", async () => {
    const t = transport();
    vi.spyOn(t, "stream").mockImplementation(stream([], new APIError({ message: "proxy" })) as never);
    vi.spyOn(t, "unary")
      .mockResolvedValueOnce({ video: video("uploading") } as never)
      .mockResolvedValueOnce({ video: video("ready") } as never);
    const v = await new Videos(t).waitUntilReady("vid_a1b2c3d4e5f6g7", { pollIntervalMs: 1 });
    expect(v.status).toBe("ready");
  });
});
