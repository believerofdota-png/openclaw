import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAttemptResult } from "./run.overflow-compaction.fixture.js";
import {
  loadRunOverflowCompactionHarness,
  mockedRunEmbeddedAttempt,
  overflowBaseRunParams,
  resetRunOverflowCompactionHarnessMocks,
} from "./run.overflow-compaction.harness.js";

let runEmbeddedPiAgent: typeof import("./run.js").runEmbeddedPiAgent;

describe("runEmbeddedPiAgent memory-only forwarding", () => {
  beforeAll(async () => {
    ({ runEmbeddedPiAgent } = await loadRunOverflowCompactionHarness());
  });

  beforeEach(() => {
    resetRunOverflowCompactionHarnessMocks();
  });

  it("passes memory-only embedded mode through to the selected backend attempt", async () => {
    mockedRunEmbeddedAttempt.mockResolvedValueOnce(makeAttemptResult());

    await runEmbeddedPiAgent({
      ...overflowBaseRunParams,
      runId: "run-memory-only-forwarding",
      embeddedMode: "memory-only",
      toolsAllow: ["memory_recall", "memory_search", "memory_get"],
      bootstrapContextMode: "lightweight",
    });

    expect(mockedRunEmbeddedAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        embeddedMode: "memory-only",
        toolsAllow: ["memory_recall", "memory_search", "memory_get"],
        bootstrapContextMode: "lightweight",
      }),
    );
  });

  it("bypasses the global embedded lane for memory-only runs", async () => {
    mockedRunEmbeddedAttempt.mockResolvedValueOnce(makeAttemptResult());
    const enqueue = vi.fn(async <T>(task: () => Promise<T>): Promise<T> => await task());

    await runEmbeddedPiAgent({
      ...overflowBaseRunParams,
      enqueue,
      runId: "run-memory-only-lane-bypass",
      embeddedMode: "memory-only",
      toolsAllow: ["memory_recall", "memory_search", "memory_get"],
      bootstrapContextMode: "lightweight",
    });

    expect(mockedRunEmbeddedAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        embeddedMode: "memory-only",
      }),
    );
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
