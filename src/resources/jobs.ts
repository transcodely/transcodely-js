import type { PartialMessage } from "@bufbuild/protobuf";

import { JobService } from "../gen/transcodely/v1/job_connect.js";
import {
  CancelJobRequest,
  ConfirmJobRequest,
  CreateJobRequest,
  GetJobRequest,
  GetOutputDownloadUrlRequest,
  type GetOutputDownloadUrlResponse,
  type Job,
  JobStatus,
  ListJobsRequest,
  WatchEventType,
  type WatchJobResponse,
  WatchJobRequest,
} from "../gen/transcodely/v1/job_pb.js";
import { PaginationRequest } from "../gen/transcodely/v1/common_pb.js";

import { JobFailedError } from "../errors.js";
import { Page } from "../pagination.js";
import { watch } from "../streaming.js";
import type { CallOptions, Transport } from "../transport/transport.js";
import { uuidv4 } from "../transport/headers.js";
import { verdict, waitFor, type Verdict, type WaitOptions } from "./wait.js";

const FAILED: Partial<Record<JobStatus, string>> = {
  [JobStatus.FAILED]: "failed",
  [JobStatus.CANCELED]: "canceled",
  [JobStatus.PARTIAL]: "partial",
};

function judgeJob(job: Job): Verdict<Job> {
  if (job.status === JobStatus.COMPLETED) return { done: job };
  const status = FAILED[job.status];
  if (!status) return undefined;
  return verdict(
    new JobFailedError({
      message: job.errorMessage ?? `Job ${job.id} ended ${status}`,
      code: job.errorCode,
      job,
    }),
  );
}

export class Jobs {
  constructor(private readonly transport: Transport) {}

  /** Create a new transcoding job. The SDK auto-generates an idempotency key
   * if you don't pass one. */
  async create(
    req: PartialMessage<CreateJobRequest>,
    opts: CallOptions = {},
  ): Promise<Job> {
    const proto = new CreateJobRequest(req);
    if (!proto.idempotencyKey) {
      proto.idempotencyKey = opts.idempotencyKey ?? uuidv4();
    }
    const res = await this.transport.unary(
      JobService,
      JobService.methods.create,
      proto,
      opts,
    );
    return res.job!;
  }

  /**
   * Fetch a job by ID. `execution` carries timings and chunking; its machine
   * fields (instance id, type, location, CPU and memory figures, exit code
   * and reason, boot duration) are not populated.
   */
  async get(id: string, opts?: CallOptions): Promise<Job> {
    const res = await this.transport.unary(
      JobService,
      JobService.methods.get,
      new GetJobRequest({ id }),
      opts,
    );
    return res.job!;
  }

  /**
   * List jobs. Returns a `Page` — `await` it for one page or `.autoPage()` to iterate all.
   * Set `inputVideoId` to list only the jobs whose input is that hosted video
   * (captions, translations, insights, highlight clips and re-encodes).
   * A `pagination.limit` of 0 or unset means the default page size.
   */
  list(req: PartialMessage<ListJobsRequest> = {}, opts?: CallOptions): Page<Job> {
    return new Page<Job>(async (cursor) => {
      const proto = new ListJobsRequest(req);
      if (cursor !== undefined) {
        proto.pagination = new PaginationRequest({
          ...(req.pagination ?? {}),
          cursor,
        });
      }
      const res = await this.transport.unary(
        JobService,
        JobService.methods.list,
        proto,
        opts,
      );
      return { items: res.jobs, nextCursor: res.pagination?.nextCursor || undefined };
    });
  }

  /** Cancel a pending or running job. */
  async cancel(id: string, opts?: CallOptions): Promise<Job> {
    const res = await this.transport.unary(
      JobService,
      JobService.methods.cancel,
      new CancelJobRequest({ id }),
      opts,
    );
    return res.job!;
  }

  /** Confirm a delayed-start job that's awaiting confirmation. */
  async confirm(id: string, opts?: CallOptions): Promise<Job> {
    const res = await this.transport.unary(
      JobService,
      JobService.methods.confirm,
      new ConfirmJobRequest({ id }),
      opts,
    );
    return res.job!;
  }

  /**
   * A short-lived download link for one completed output file of a job that
   * writes to Transcodely-managed storage. A browser following it saves the
   * file (named after the file as it is stored) rather than playing it.
   * Returns the full response: `downloadUrl`, `expiresAt` (one hour by
   * default), `filename`, `contentType`, and `sizeBytes` when known.
   *
   * Only single-file outputs (mp4, webm, mov, mkv) can be downloaded. Rejects
   * with `PreconditionError` whose `code` is `output_not_single_file` for an
   * HLS, DASH or adaptive output (play it through `JobOutput.signedUrl`),
   * `output_not_completed` while the output has not completed,
   * `output_not_managed` when the job writes to your own storage, and
   * `output_deleted` when the file is no longer stored; with `NotFoundError`
   * for a job of another app or an output that is not one of this job's.
   *
   * The link is a bearer link: anyone holding it can download the file until
   * `expiresAt`, so do not log or share it. A new link is made on every call,
   * and the download itself is not billed.
   */
  getOutputDownloadUrl(
    jobId: string,
    outputId: string,
    opts?: CallOptions,
  ): Promise<GetOutputDownloadUrlResponse> {
    return this.transport.unary(
      JobService,
      JobService.methods.getOutputDownloadUrl,
      new GetOutputDownloadUrlRequest({ jobId, outputId }),
      opts,
    );
  }

  /** Stream live updates for a job. Auto-reconnects on transient failures and
   * filters HEARTBEAT events; stream ends when the job hits a terminal state. */
  watch(
    id: string,
    opts: { signal?: AbortSignal; includeHeartbeats?: boolean } = {},
  ): AsyncIterable<WatchJobResponse> {
    return watch<WatchJobResponse>(
      (signal) =>
        this.transport.stream(
          JobService,
          JobService.methods.watch,
          new WatchJobRequest({ id }),
          { signal },
        ),
      {
        includeHeartbeats: opts.includeHeartbeats,
        signal: opts.signal,
        isHeartbeat: (event) => event.event === WatchEventType.HEARTBEAT,
      },
    );
  }

  /**
   * Resolves with the job once it is `completed`. Rejects with
   * `JobFailedError` (carrying the job) when it ends `failed`, `canceled` or
   * `partial`, and with `WaitTimeoutError` after `timeoutMs`. Follows the
   * Watch stream, and polls `get` every `pollIntervalMs` when the stream
   * cannot be used. A job awaiting confirmation keeps waiting: call `confirm`.
   */
  waitUntilDone(id: string, opts: WaitOptions = {}): Promise<Job> {
    return waitFor<Job>(
      {
        what: `Job ${id}`,
        watch: (signal) => mapJobs(this.watch(id, { signal })),
        get: (signal) => this.get(id, { signal }),
        judge: judgeJob,
      },
      opts,
    );
  }
}

async function* mapJobs(events: AsyncIterable<WatchJobResponse>): AsyncIterable<Job | undefined> {
  for await (const e of events) yield e.job;
}
