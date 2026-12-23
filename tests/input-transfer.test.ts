import { describe, expect, it } from "vitest";

import { deserialize } from "../src/codec/json.js";
import { WatchJobResponse } from "../src/gen/transcodely/v1/job_pb.js";
import type { InputTransfer } from "../src/index.js";

function transferOf(job: Record<string, unknown>): InputTransfer | undefined {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ event: "progress", job: { id: "job_abc123def456", ...job } }),
  );
  return deserialize(bytes, WatchJobResponse).job?.inputTransfer;
}

describe("job input transfer", () => {
  it("decodes the bytes fetched and the size of the source", () => {
    const transfer = transferOf({
      status: "pending",
      input_transfer: { bytes_received: "5368709120", total_bytes: "10737418240" },
    });

    expect(transfer?.bytesReceived).toBe(5368709120n);
    expect(transfer?.totalBytes).toBe(10737418240n);
  });

  it("leaves totalBytes undefined when the size is not known", () => {
    const transfer = transferOf({
      status: "pending",
      input_transfer: { bytes_received: "2048" },
    });

    expect(transfer?.bytesReceived).toBe(2048n);
    expect(transfer?.totalBytes).toBeUndefined();
  });

  it("is undefined outside the fetch", () => {
    expect(transferOf({ status: "processing" })).toBeUndefined();
  });
});
