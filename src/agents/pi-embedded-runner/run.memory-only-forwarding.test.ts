import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { CommandQueueEnqueueFn } from "../../process/command-queue.types.js";
import { makeAttemptResult } from "./run.overflow-compaction.fixture.js";
import {
  loadRunOverflowCompactionHarness,
  mockedGlobalHookRunner,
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
      requiredFirstToolName: "memory_recall",
      requiredFirstToolParams: { query: "favorite food" },
      bootstrapContextMode: "lightweight",
    });

    expect(mockedRunEmbeddedAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        embeddedMode: "memory-only",
        toolsAllow: ["memory_recall", "memory_search", "memory_get"],
        requiredFirstToolName: "memory_recall",
        requiredFirstToolParams: { query: "favorite food" },
        bootstrapContextMode: "lightweight",
      }),
    );
  });

  it("bypasses the global embedded lane for memory-only runs", async () => {
    mockedRunEmbeddedAttempt.mockResolvedValueOnce(makeAttemptResult());
    let enqueueCallCount = 0;
    const enqueue: CommandQueueEnqueueFn = async <T>(task: () => Promise<T>): Promise<T> => {
      enqueueCallCount += 1;
      return await task();
    };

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
    expect(enqueueCallCount).toBe(1);
  });

  it("starts eager turn prepare before dispatching the backend attempt", async () => {
    const order: string[] = [];
    mockedGlobalHookRunner.hasEagerAgentTurnPrepareHooks.mockReturnValue(true);
    mockedGlobalHookRunner.runEagerAgentTurnPrepare.mockImplementationOnce(async () => {
      order.push("eager");
      return { prependContext: "memory context" };
    });
    mockedRunEmbeddedAttempt.mockImplementationOnce(async (params) => {
      order.push("attempt");
      await expect(
        (params as { eagerAgentTurnPrepareResult?: Promise<unknown> }).eagerAgentTurnPrepareResult,
      ).resolves.toMatchObject({ prependContext: "memory context" });
      return makeAttemptResult();
    });

    await runEmbeddedPiAgent({
      ...overflowBaseRunParams,
      runId: "run-eager-turn-prepare",
    });

    expect(order).toEqual(["eager", "attempt"]);
    expect(mockedGlobalHookRunner.runEagerAgentTurnPrepare).toHaveBeenCalledWith(
      { prompt: "hello", messages: [], queuedInjections: [] },
      expect.objectContaining({
        runId: "run-eager-turn-prepare",
        sessionId: "test-session",
        sessionKey: "test-key",
        modelProviderId: "anthropic",
        modelId: "test-model",
      }),
    );
  });

  it("does not start eager turn prepare for memory-only embedded runs", async () => {
    mockedGlobalHookRunner.hasEagerAgentTurnPrepareHooks.mockReturnValue(true);
    mockedRunEmbeddedAttempt.mockResolvedValueOnce(makeAttemptResult());

    await runEmbeddedPiAgent({
      ...overflowBaseRunParams,
      runId: "run-memory-only-no-eager",
      embeddedMode: "memory-only",
      toolsAllow: ["memory_recall", "memory_search", "memory_get"],
      bootstrapContextMode: "lightweight",
    });

    expect(mockedGlobalHookRunner.runEagerAgentTurnPrepare).not.toHaveBeenCalled();
    expect(mockedRunEmbeddedAttempt).toHaveBeenCalledWith(
      expect.objectContaining({
        embeddedMode: "memory-only",
        eagerAgentTurnPrepareResult: undefined,
      }),
    );
  });
});
