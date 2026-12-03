/**
 * Shared engine of `client.jobs.waitUntilDone` and
 * `client.videos.waitUntilReady`: follow the resource's Watch stream (its
 * first event is a snapshot, so a resource already finished settles at once)
 * and, if the stream cannot be used or ends early, poll `get` instead.
 */

import { WaitTimeoutError } from "../errors.js";

export interface WaitOptions {
  /**
   * Give up after this many milliseconds with `WaitTimeoutError`. There is no
   * default: without it (or a `signal`) the wait lasts as long as it takes.
   */
  timeoutMs?: number;
  /** Stop waiting when this signal aborts; the promise rejects with its reason. */
  signal?: AbortSignal;
  /**
   * Polling interval when the stream is unavailable. Default 3000 ms. An error
   * from `get` while polling (after the client's own retries) rejects the wait.
   */
  pollIntervalMs?: number;
}

/** What one observed state means: keep waiting, done (resolve), or failed (reject with the error). */
export type Verdict<T> = { done: T } | { failed: Error } | undefined;

interface Engine<T> {
  what: string;
  watch: (signal: AbortSignal) => AsyncIterable<T | undefined>;
  get: (signal: AbortSignal) => Promise<T>;
  judge: (value: T) => Verdict<T>;
}

export async function waitFor<T>(engine: Engine<T>, opts: WaitOptions = {}): Promise<T> {
  const ac = new AbortController();
  const onAbort = () => ac.abort(opts.signal!.reason);
  if (opts.signal?.aborted) throw opts.signal.reason;
  opts.signal?.addEventListener("abort", onAbort);
  const timer =
    opts.timeoutMs === undefined
      ? undefined
      : setTimeout(
          () => ac.abort(new WaitTimeoutError({ message: `${engine.what} did not finish within ${opts.timeoutMs} ms` })),
          opts.timeoutMs,
        );
  const signal = ac.signal;
  const settle = (value: T): T | undefined => {
    const verdict = engine.judge(value);
    if (!verdict) return undefined;
    if ("failed" in verdict) throw verdict.failed;
    return verdict.done;
  };
  try {
    try {
      for await (const value of engine.watch(signal)) {
        if (value === undefined) continue;
        const done = settle(value);
        if (done !== undefined) return done;
      }
    } catch (err) {
      // Our own verdict, a timeout or the caller's abort: final.
      if (signal.aborted) throw signal.reason;
      if (isVerdictError(err)) throw err;
      // Anything else (a stream the runtime or a proxy cannot carry): poll.
    }
    for (;;) {
      if (signal.aborted) throw signal.reason;
      const done = settle(await engine.get(signal));
      if (done !== undefined) return done;
      await sleep(opts.pollIntervalMs ?? 3000, signal);
    }
  } catch (err) {
    throw signal.aborted ? signal.reason : err;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
    ac.abort();
  }
}

const verdictErrors = new WeakSet<object>();

/** Marks an error as a verdict, so the stream's catch does not fall back to polling on it. */
export function verdict<E extends Error>(err: E): { failed: E } {
  verdictErrors.add(err);
  return { failed: err };
}

function isVerdictError(err: unknown): boolean {
  return typeof err === "object" && err !== null && verdictErrors.has(err);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
