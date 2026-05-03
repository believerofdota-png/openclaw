import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { makeAttemptResult } from "./run.overflow-compaction.fixture.js";
import {
  loadRunOverflowCompactionHarness,
  mockedRunEmbeddedAttempt,
  overflowBaseRunParams,
  resetRunOverflowCompactionHarnessMocks,
} from "./run.overflow-compaction.harness.js";

let runEmbeddedPiAgent: typeof import("./run.js").runEmbeddedPiAgent;

// Issue #76293. The wedge: a stalled provider (Anthropic Sonnet 4.6 in the
// reporter's incidents) returns from the LLM call with idleTimedOut=true and
// zero output tokens. The outer run loop, before this fix, would happily
// kick off the next attempt, and pi-agent-core's per-attempt session +
// timeout wrapper would do the same dance again. With profile failover
// configured, the same wedge could play out across the whole fallback chain
// and rack up hundreds of paid model calls in seconds.
//
// These tests drive the run loop through that exact pattern via the
// existing harness (mockedRunEmbeddedAttempt feeds synthetic attempt
// results) and prove the breaker bails before paid call number 6.
describe("idle-timeout cost-runaway breaker (#76293)", () => {
  beforeAll(async () => {
    ({ runEmbeddedPiAgent } = await loadRunOverflowCompactionHarness());
  });

  beforeEach(() => {
    resetRunOverflowCompactionHarnessMocks();
  });

  function queueWedgedAttempt() {
    mockedRunEmbeddedAttempt.mockResolvedValueOnce(
      makeAttemptResult({
        timedOut: true,
        idleTimedOut: true,
        assistantTexts: [],
        attemptUsage: { input: 5000, output: 0, total: 5000 },
      }),
    );
  }

  function queueProductiveButTimedOutAttempt() {
    // Idle timeout fired AFTER the model produced some tokens. The breaker
    // must NOT count this as a wedged provider, because the model is alive
    // (just slow at the tail of the response).
    mockedRunEmbeddedAttempt.mockResolvedValueOnce(
      makeAttemptResult({
        timedOut: true,
        idleTimedOut: true,
        assistantTexts: ["partial response..."],
        attemptUsage: { input: 5000, output: 220, total: 5220 },
      }),
    );
  }

  it("halts the outer retry loop after 5 consecutive idle timeouts with zero output", async () => {
    // Queue 12 wedged attempts. Without the breaker, the loop would call
    // through to runEmbeddedAttempt every time until MAX_RUN_LOOP_ITERATIONS
    // (a much higher backstop). With the breaker (cap=5), the 6th call
    // should never happen.
    for (let i = 0; i < 12; i += 1) {
      queueWedgedAttempt();
    }

    const result = await runEmbeddedPiAgent(overflowBaseRunParams);

    expect(mockedRunEmbeddedAttempt).toHaveBeenCalledTimes(5);
    expect(result.meta.error).toBeDefined();
    expect(String(result.meta.error)).toMatch(/cost-runaway breaker tripped/i);
  });

  it("does not trip when the model produced any output, even if every attempt also timed out", async () => {
    // 8 attempts, each timed out but each produced output tokens. Slow but
    // alive. The breaker must stay disarmed because the model is responsive,
    // even though idleTimedOut keeps firing.
    for (let i = 0; i < 8; i += 1) {
      queueProductiveButTimedOutAttempt();
    }

    const result = await runEmbeddedPiAgent(overflowBaseRunParams);

    // The loop should NOT have been short-circuited by the breaker. Some
    // other retry guard (e.g. MAX_SAME_MODEL_IDLE_TIMEOUT_RETRIES, or the
    // MAX_RUN_LOOP_ITERATIONS backstop, or normal failover-throws) decides
    // when to stop. Either way the breaker error string must NOT appear.
    expect(String(result.meta.error ?? "")).not.toMatch(/cost-runaway breaker tripped/i);
  });

  it("resets the counter when an attempt produces output between wedged attempts", async () => {
    // 4 wedged attempts (one short of the cap), then 1 productive-but-timed-
    // out attempt that resets the counter, then 4 more wedged attempts.
    // Total of 8 wedged attempts but no run of 5 in a row, so the breaker
    // must not trip on this sequence.
    for (let i = 0; i < 4; i += 1) {
      queueWedgedAttempt();
    }
    queueProductiveButTimedOutAttempt();
    for (let i = 0; i < 4; i += 1) {
      queueWedgedAttempt();
    }

    const result = await runEmbeddedPiAgent(overflowBaseRunParams);

    expect(String(result.meta.error ?? "")).not.toMatch(/cost-runaway breaker tripped/i);
  });
});
