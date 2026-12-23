/**
 * Type-level tests for the InputTransfer re-export. Dropping it from
 * `src/index.ts`, or letting it drift from the type of `Job.inputTransfer`,
 * is a compile error. Enforced by `pnpm typecheck`; not executed by vitest.
 */
import * as gen from "../../src/gen/transcodely/v1/job_pb.js";
import type { InputTransfer, Job } from "../../src/index.js";

/** Compile error unless `A` and `B` are the *exact* same type. */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function expectType<_Pass extends true>(): void {}

expectType<Equal<InputTransfer, gen.InputTransfer>>();
expectType<Equal<Job["inputTransfer"], InputTransfer | undefined>>();
expectType<Equal<InputTransfer["bytesReceived"], bigint>>();
expectType<Equal<InputTransfer["totalBytes"], bigint | undefined>>();
