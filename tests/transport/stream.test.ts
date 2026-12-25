/**
 * A watch over the real transport: how long a stream may last, what a lost
 * connection does to it, how an error inside it is classed, and what leaving
 * it early does to the connection.
 */

import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, it, vi } from "vitest";

import {
  APIConnectionError,
  APIError,
  AuthenticationError,
  InvalidRequestError,
  NotFoundError,
  PermissionError,
  PreconditionError,
  RateLimitError,
  TranscodelyError,
} from "../../src/errors.js";
import { Jobs } from "../../src/resources/jobs.js";
import { Transport, type TransportConfig } from "../../src/transport/transport.js";

const enc = new TextEncoder();

function frame(flags: number, body: unknown): Uint8Array {
  const payload = enc.encode(JSON.stringify(body));
  const out = new Uint8Array(5 + payload.length);
  out[0] = flags;
  new DataView(out.buffer).setUint32(1, payload.length, false);
  out.set(payload, 5);
  return out;
}

const snapshot = () => frame(0, { event: "snapshot", job: { id: "job_1", status: "processing" } });
const updated = (progress = 50) => frame(0, { event: "updated", job: { id: "job_1", status: "processing", progress } });
const finished = () => frame(0, { event: "updated", job: { id: "job_1", status: "completed" } });
const end = (body: unknown = {}) => frame(2, body);

/** What one connection plays: frames, pauses in ms, an error that cuts it, or `"hang"` to stay open. */
type Step = Uint8Array | number | Error | "hang";

/** A fetch whose nth call plays the nth script (the last one repeats), honouring its abort signal as a real one does. */
function server(...scripts: Step[][]) {
  const canceled: number[] = [];
  let calls = 0;
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    const n = calls++;
    const signal = init.signal!;
    const script = scripts[Math.min(n, scripts.length - 1)]!;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        let over = false;
        const fail = (e: unknown) => {
          if (over) return;
          over = true;
          c.error(e);
        };
        signal.addEventListener("abort", () => fail(signal.reason));
        void (async () => {
          for (const step of script) {
            if (over || step === "hang") return;
            if (typeof step === "number") await new Promise((r) => setTimeout(r, step));
            else if (step instanceof Error) return fail(step);
            else c.enqueue(step);
          }
          if (over) return;
          over = true;
          c.close();
        })();
      },
      cancel() {
        canceled.push(n);
      },
    });
    return new Response(body, { status: 200, headers: { "x-request-id": "req_1" } });
  });
  return { fetchImpl, canceled };
}

const jobs = (s: { fetchImpl: unknown }, cfg: Partial<TransportConfig> = {}) =>
  new Jobs(new Transport({ apiKey: "ak_test", baseUrl: "https://api.test", fetchImpl: s.fetchImpl as typeof fetch, ...cfg }));

async function drain(stream: AsyncIterable<{ job?: { status: number; progress?: number } }>): Promise<number> {
  let n = 0;
  for await (const _ of stream) n++;
  return n;
}

const caught = (p: Promise<unknown>) => p.then(() => undefined, (e: unknown) => e);

describe("how long a watch lasts", () => {
  it("outlives the request timeout for as long as the API keeps sending", async () => {
    const s = server([snapshot(), 250, updated(), 250, finished(), end()]);
    await expect(drain(jobs(s, { timeoutMs: 200 }).watch("job_1"))).resolves.toBe(3);
    expect(s.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("still gives up on a connection that never answers with a first event", async () => {
    const s = server([200, snapshot(), end()]);
    const err = await caught(drain(jobs(s, { timeoutMs: 20 }).watch("job_1")));
    expect(err).toBeInstanceOf(TranscodelyError);
    expect((err as Error).message).toBe("request timed out after 20ms");
    // Not a lost connection to reconnect: the waitUntil helpers go on to poll.
    expect(s.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reconnects when an open stream goes silent for 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      const s = server([snapshot(), "hang"], [finished(), end()]);
      const done = drain(jobs(s).watch("job_1"));
      await vi.advanceTimersByTimeAsync(29_000);
      expect(s.fetchImpl).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(done).resolves.toBe(2);
      expect(s.fetchImpl).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not count the time a caller spends on an event as silence", async () => {
    vi.useFakeTimers();
    try {
      const s = server([snapshot(), finished(), end()]);
      const done = (async () => {
        let n = 0;
        for await (const _ of jobs(s).watch("job_1")) {
          n++;
          await new Promise((r) => setTimeout(r, 45_000));
        }
        return n;
      })();
      await vi.advanceTimersByTimeAsync(120_000);
      await expect(done).resolves.toBe(2);
      expect(s.fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a watch whose connection drops", () => {
  it.each([
    ["is reset", [snapshot(), 5, new TypeError("terminated")]],
    ["closes without an end-of-stream frame", [snapshot()]],
    ["closes in the middle of a frame", [snapshot(), updated().slice(0, 9)]],
  ] as [string, Step[]][])("reconnects when it %s", async (_what, script) => {
    const s = server(script, [finished(), end()]);
    await expect(drain(jobs(s).watch("job_1"))).resolves.toBe(2);
    expect(s.fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps the caller's own abort as it is, without reconnecting", async () => {
    const s = server([snapshot(), "hang"]);
    const ac = new AbortController();
    const reason = new Error("enough");
    setTimeout(() => ac.abort(reason), 20);
    expect(await caught(drain(jobs(s).watch("job_1", { signal: ac.signal })))).toBe(reason);
    expect(s.fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("an error inside a watch", () => {
  it.each([
    ["not_found", 404, NotFoundError],
    ["unauthenticated", 401, AuthenticationError],
    ["permission_denied", 403, PermissionError],
    ["resource_exhausted", 429, RateLimitError],
    ["failed_precondition", 400, PreconditionError],
    ["invalid_argument", 400, InvalidRequestError],
    ["internal", 500, APIError],
    ["unavailable", 503, APIError],
    ["some_future_code", 400, InvalidRequestError],
  ] as const)("%s has the class and status %i the same refusal of an ordinary call has", async (code, status, Class) => {
    const s = server([end({ error: { code, message: "no" } })]);
    const err = (await caught(drain(jobs(s).watch("job_1")))) as TranscodelyError;
    expect(err).toBeInstanceOf(Class);
    expect(err).toMatchObject({ type: code, httpStatus: status, message: "no", requestId: "req_1" });
    expect(s.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("carries the error-code and retry-after the end-of-stream metadata holds", async () => {
    const s = server([
      end({
        error: { code: "resource_exhausted", message: "slow down" },
        metadata: { "error-code": ["watch_rate_limited"], "Retry-After": ["7"], "bad name": ["x"] },
      }),
    ]);
    const err = (await caught(drain(jobs(s).watch("job_1")))) as RateLimitError;
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).toMatchObject({ code: "watch_rate_limited", retryAfterMs: 7000 });
  });
});

describe("leaving a watch early", () => {
  it("closes the connection", async () => {
    const s = server([snapshot(), "hang"]);
    for await (const _ of jobs(s).watch("job_1")) break;
    expect(s.canceled).toEqual([0]);
  });
});

describe("the lost-connection error", () => {
  it("is an APIConnectionError once the reconnects run out", async () => {
    vi.useFakeTimers();
    try {
      // Every connection dies right after its snapshot: that is not progress.
      const s = server([snapshot(), 5, new TypeError("terminated")]);
      const err = caught(drain(jobs(s).watch("job_1")));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await err).toBeInstanceOf(APIConnectionError);
      expect(s.fetchImpl).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not use up reconnects while each connection makes progress", async () => {
    vi.useFakeTimers();
    try {
      const cut: Step[] = [snapshot(), updated(), 5, new TypeError("terminated")];
      const s = server(cut, cut, cut, cut, cut, cut, cut, cut, [finished(), end()]);
      const done = drain(jobs(s).watch("job_1"));
      await vi.advanceTimersByTimeAsync(120_000);
      await expect(done).resolves.toBe(17);
      expect(s.fetchImpl).toHaveBeenCalledTimes(9);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("over a real socket", () => {
  async function withServer(
    answer: (res: ServerResponse, n: number) => void,
    use: (client: Jobs) => Promise<void>,
  ): Promise<void> {
    let n = 0;
    const http = createServer((req, res) => {
      req.resume();
      res.writeHead(200, { "content-type": "application/connect+json" });
      answer(res, ++n);
    });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    try {
      await use(new Jobs(new Transport({ apiKey: "ak_test", baseUrl })));
    } finally {
      http.closeAllConnections();
      await new Promise((r) => http.close(r));
    }
  }

  it("a cut connection is reconnected", async () => {
    await withServer(
      (res, n) => {
        if (n > 1) return void res.end(Buffer.concat([finished(), end()]));
        res.write(snapshot());
        setTimeout(() => res.destroy(), 30);
      },
      async (client) => expect(await drain(client.watch("job_1"))).toBe(2),
    );
  });

  it("leaving the loop closes the socket", async () => {
    let closed: Promise<void> | undefined;
    await withServer(
      (res) => {
        closed = new Promise((r) => res.on("close", r));
        res.write(snapshot());
      },
      async (client) => {
        for await (const _ of client.watch("job_1")) break;
        await closed;
      },
    );
  });
});
