import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../../../config/config.js";
import {
  DEFAULT_LLM_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_CONSECUTIVE_LLM_IDLE_TIMEOUTS,
  resolveLlmIdleTimeoutMs,
  streamWithIdleTimeout,
} from "./llm-idle-timeout.js";

describe("resolveLlmIdleTimeoutMs", () => {
  it("returns default when config is undefined", () => {
    expect(resolveLlmIdleTimeoutMs()).toBe(DEFAULT_LLM_IDLE_TIMEOUT_MS);
  });

  it("returns default when agent defaults are missing", () => {
    const cfg = { agents: {} } as OpenClawConfig;
    expect(resolveLlmIdleTimeoutMs({ cfg })).toBe(DEFAULT_LLM_IDLE_TIMEOUT_MS);
  });

  it("caps agents.defaults.timeoutSeconds fallback at the default idle watchdog", () => {
    const cfg = { agents: { defaults: { timeoutSeconds: 300 } } } as OpenClawConfig;
    expect(resolveLlmIdleTimeoutMs({ cfg })).toBe(DEFAULT_LLM_IDLE_TIMEOUT_MS);
  });

  it("uses agents.defaults.timeoutSeconds when it is shorter than the default idle watchdog", () => {
    const cfg = { agents: { defaults: { timeoutSeconds: 30 } } } as OpenClawConfig;
    expect(resolveLlmIdleTimeoutMs({ cfg })).toBe(30_000);
  });

  it("caps an explicit run timeout override at the default idle watchdog", () => {
    expect(resolveLlmIdleTimeoutMs({ runTimeoutMs: 900_000 })).toBe(DEFAULT_LLM_IDLE_TIMEOUT_MS);
  });

  it("uses an explicit run timeout override when shorter than the default idle watchdog", () => {
    expect(resolveLlmIdleTimeoutMs({ runTimeoutMs: 30_000 })).toBe(30_000);
  });

  it("disables the idle watchdog when an explicit run timeout disables timeouts", () => {
    expect(resolveLlmIdleTimeoutMs({ runTimeoutMs: 2_147_000_000 })).toBe(0);
  });

  it("uses the provider request timeout as the model idle watchdog", () => {
    expect(resolveLlmIdleTimeoutMs({ modelRequestTimeoutMs: 300_000 })).toBe(300_000);
  });

  it("caps provider request timeout at the max safe timeout", () => {
    expect(resolveLlmIdleTimeoutMs({ modelRequestTimeoutMs: 10_000_000_000 })).toBe(2_147_000_000);
  });

  it("ignores invalid provider request timeout values", () => {
    expect(resolveLlmIdleTimeoutMs({ modelRequestTimeoutMs: -1 })).toBe(
      DEFAULT_LLM_IDLE_TIMEOUT_MS,
    );
    expect(resolveLlmIdleTimeoutMs({ modelRequestTimeoutMs: Infinity })).toBe(
      DEFAULT_LLM_IDLE_TIMEOUT_MS,
    );
  });

  it("bounds provider request timeout by agents.defaults.timeoutSeconds when shorter", () => {
    const cfg = {
      agents: { defaults: { timeoutSeconds: 45 } },
    } as OpenClawConfig;
    expect(resolveLlmIdleTimeoutMs({ cfg, modelRequestTimeoutMs: 300_000 })).toBe(45_000);
  });

  it("bounds provider request timeout by explicit run timeout when shorter", () => {
    expect(resolveLlmIdleTimeoutMs({ modelRequestTimeoutMs: 300_000, runTimeoutMs: 45_000 })).toBe(
      45_000,
    );
  });

  it("uses provider request timeout for cron model calls", () => {
    expect(resolveLlmIdleTimeoutMs({ trigger: "cron", modelRequestTimeoutMs: 300_000 })).toBe(
      300_000,
    );
  });

  it("disables the default idle timeout for cron when no timeout is configured", () => {
    expect(resolveLlmIdleTimeoutMs({ trigger: "cron" })).toBe(0);

    const cfg = { agents: { defaults: {} } } as OpenClawConfig;
    expect(resolveLlmIdleTimeoutMs({ cfg, trigger: "cron" })).toBe(0);
  });

  it("caps agents.defaults.timeoutSeconds for cron before disabling the default idle timeout", () => {
    const cfg = { agents: { defaults: { timeoutSeconds: 300 } } } as OpenClawConfig;
    expect(resolveLlmIdleTimeoutMs({ cfg, trigger: "cron" })).toBe(DEFAULT_LLM_IDLE_TIMEOUT_MS);
  });
});

describe("streamWithIdleTimeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Helper to create a mock async iterable
  function createMockAsyncIterable<T>(chunks: T[]): AsyncIterable<T> {
    return {
      [Symbol.asyncIterator]() {
        let index = 0;
        return {
          async next() {
            if (index < chunks.length) {
              return { done: false, value: chunks[index++] };
            }
            return { done: true, value: undefined };
          },
          async return() {
            return { done: true, value: undefined };
          },
        };
      },
    };
  }

  function createNeverYieldingStream(): AsyncIterable<unknown> {
    return {
      [Symbol.asyncIterator]() {
        return {
          async next() {
            return new Promise<IteratorResult<unknown>>(() => {});
          },
        };
      },
    };
  }

  it("wraps stream function", () => {
    const mockStream = createMockAsyncIterable([]);
    const baseFn = vi.fn().mockReturnValue(mockStream);
    const wrapped = streamWithIdleTimeout(baseFn, 1000);
    expect(typeof wrapped).toBe("function");
  });

  it("passes through model, context, and options", async () => {
    const mockStream = createMockAsyncIterable([]);
    const baseFn = vi.fn().mockReturnValue(mockStream);
    const wrapped = streamWithIdleTimeout(baseFn, 1000);

    const model = { api: "openai" } as Parameters<typeof baseFn>[0];
    const context = {} as Parameters<typeof baseFn>[1];
    const options = {} as Parameters<typeof baseFn>[2];

    void wrapped(model, context, options);

    expect(baseFn).toHaveBeenCalledWith(model, context, options);
  });

  it("throws on idle timeout", async () => {
    vi.useFakeTimers();
    const slowStream = createNeverYieldingStream();
    const baseFn = vi.fn().mockReturnValue(slowStream);
    const wrapped = streamWithIdleTimeout(baseFn, 50); // 50ms timeout

    const model = {} as Parameters<typeof baseFn>[0];
    const context = {} as Parameters<typeof baseFn>[1];
    const options = {} as Parameters<typeof baseFn>[2];

    const stream = wrapped(model, context, options) as AsyncIterable<unknown>;
    const iterator = stream[Symbol.asyncIterator]();

    const next = expect(iterator.next()).rejects.toThrow(/LLM idle timeout/);
    await vi.advanceTimersByTimeAsync(50);
    await next;
  });

  it("resets timer on each chunk", async () => {
    const chunks = [{ text: "a" }, { text: "b" }, { text: "c" }];
    const mockStream = createMockAsyncIterable(chunks);
    const baseFn = vi.fn().mockReturnValue(mockStream);
    const wrapped = streamWithIdleTimeout(baseFn, 1000);

    const model = {} as Parameters<typeof baseFn>[0];
    const context = {} as Parameters<typeof baseFn>[1];
    const options = {} as Parameters<typeof baseFn>[2];

    const stream = wrapped(model, context, options) as AsyncIterable<unknown>;
    const results: unknown[] = [];

    for await (const chunk of stream) {
      results.push(chunk);
    }

    expect(results).toHaveLength(3);
    expect(results).toEqual(chunks);
  });

  it("handles stream with delays between chunks", async () => {
    vi.useFakeTimers();
    // Create a stream with small delays
    const delayedStream: AsyncIterable<{ text: string }> = {
      [Symbol.asyncIterator]() {
        let count = 0;
        return {
          async next() {
            if (count < 3) {
              await new Promise((r) => setTimeout(r, 10)); // 10ms delay
              return { done: false, value: { text: String(count++) } };
            }
            return { done: true, value: undefined };
          },
        };
      },
    };

    const baseFn = vi.fn().mockReturnValue(delayedStream);
    const wrapped = streamWithIdleTimeout(baseFn, 100); // 100ms timeout - should be enough

    const model = {} as Parameters<typeof baseFn>[0];
    const context = {} as Parameters<typeof baseFn>[1];
    const options = {} as Parameters<typeof baseFn>[2];

    const stream = wrapped(model, context, options) as AsyncIterable<{ text: string }>;
    const results: { text: string }[] = [];

    const collect = (async () => {
      for await (const chunk of stream) {
        results.push(chunk);
      }
    })();

    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(10);
    }
    await collect;

    expect(results).toHaveLength(3);
  });

  it("calls timeout hook on idle timeout", async () => {
    vi.useFakeTimers();
    const slowStream = createNeverYieldingStream();
    const baseFn = vi.fn().mockReturnValue(slowStream);
    const onIdleTimeout = vi.fn();
    const wrapped = streamWithIdleTimeout(baseFn, 50, onIdleTimeout); // 50ms timeout

    const model = {} as Parameters<typeof baseFn>[0];
    const context = {} as Parameters<typeof baseFn>[1];
    const options = {} as Parameters<typeof baseFn>[2];

    const stream = wrapped(model, context, options) as AsyncIterable<unknown>;
    const iterator = stream[Symbol.asyncIterator]();

    const next = iterator.next().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(50);
    const error = await next;

    // Verify the error message is preserved
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/LLM idle timeout/);
    expect(onIdleTimeout).toHaveBeenCalledTimes(1);
    const [timeoutError] = onIdleTimeout.mock.calls[0] ?? [];
    expect(timeoutError).toBeInstanceOf(Error);
    expect((timeoutError as Error).message).toMatch(/LLM idle timeout/);
  });

  describe("circuit breaker - issue #76293", () => {
    // Drives N consecutive idle-timeout invocations of the wrapped streamFn
    // and returns how many times the underlying baseFn was actually called.
    // The whole point of the breaker is that this number stops growing once
    // the cap is reached, even if the simulated retry loop keeps calling.
    async function driveTimeouts(params: {
      wrapped: ReturnType<typeof streamWithIdleTimeout>;
      baseFn: ReturnType<typeof vi.fn>;
      simulatedRetries: number;
      timeoutMs: number;
    }): Promise<number> {
      const model = {} as Parameters<typeof params.baseFn>[0];
      const context = {} as Parameters<typeof params.baseFn>[1];
      const opts = {} as Parameters<typeof params.baseFn>[2];

      // We deliberately keep looping past the cap so a regression where the
      // breaker stops refusing after some count is exposed by baseFn.calls
      // creeping above the expected ceiling.
      for (let i = 0; i < params.simulatedRetries; i += 1) {
        try {
          const stream = params.wrapped(model, context, opts) as AsyncIterable<unknown>;
          const iterator = stream[Symbol.asyncIterator]();
          const settled = iterator.next().catch((error: unknown) => error);
          await vi.advanceTimersByTimeAsync(params.timeoutMs);
          await settled;
        } catch {
          // Synchronous throw from the breaker counts as a refused call,
          // which is the whole point: no baseFn invocation, no paid model
          // call.
        }
      }

      return params.baseFn.mock.calls.length;
    }

    it("caps baseFn invocations after N consecutive idle timeouts (default cap)", async () => {
      vi.useFakeTimers();
      const slowStream = createNeverYieldingStream();
      const baseFn = vi.fn().mockReturnValue(slowStream);
      const wrapped = streamWithIdleTimeout(baseFn, 50);

      // Simulate an upstream retry loop that hammers the wrapper 50 times.
      // The default cap is small enough that baseFn must be called far fewer
      // times than the loop attempted.
      const baseFnCalls = await driveTimeouts({
        wrapped,
        baseFn,
        simulatedRetries: 50,
        timeoutMs: 50,
      });

      expect(baseFnCalls).toBe(DEFAULT_MAX_CONSECUTIVE_LLM_IDLE_TIMEOUTS);
      expect(baseFnCalls).toBeLessThan(50);
    });

    it("respects an explicit smaller cap", async () => {
      vi.useFakeTimers();
      const slowStream = createNeverYieldingStream();
      const baseFn = vi.fn().mockReturnValue(slowStream);
      const wrapped = streamWithIdleTimeout(baseFn, 50, undefined, {
        maxConsecutiveTimeouts: 3,
      });

      const baseFnCalls = await driveTimeouts({
        wrapped,
        baseFn,
        simulatedRetries: 20,
        timeoutMs: 50,
      });

      expect(baseFnCalls).toBe(3);
    });

    it("disables the breaker when cap is 0 (escape hatch for power users)", async () => {
      vi.useFakeTimers();
      const slowStream = createNeverYieldingStream();
      const baseFn = vi.fn().mockReturnValue(slowStream);
      const wrapped = streamWithIdleTimeout(baseFn, 50, undefined, {
        maxConsecutiveTimeouts: 0,
      });

      const baseFnCalls = await driveTimeouts({
        wrapped,
        baseFn,
        simulatedRetries: 12,
        timeoutMs: 50,
      });

      expect(baseFnCalls).toBe(12);
    });

    it("reports the breaker trip via onIdleTimeout so the run still aborts", async () => {
      vi.useFakeTimers();
      const slowStream = createNeverYieldingStream();
      const baseFn = vi.fn().mockReturnValue(slowStream);
      const onIdleTimeout = vi.fn();
      const wrapped = streamWithIdleTimeout(baseFn, 50, onIdleTimeout, {
        maxConsecutiveTimeouts: 2,
      });

      await driveTimeouts({
        wrapped,
        baseFn,
        simulatedRetries: 5,
        timeoutMs: 50,
      });

      // 2 real timeouts (which already call onIdleTimeout) plus at least one
      // breaker-trip refusal that also calls it. The exact total depends on
      // how many simulated retries kept hitting the wrapper, but we want at
      // least one trip-call so the surrounding run gets the same abort
      // signal it would for a regular timeout.
      const messages = onIdleTimeout.mock.calls.map(
        ([err]) => (err as Error | undefined)?.message ?? "",
      );
      const trips = messages.filter((m) => m.includes("circuit breaker tripped"));
      expect(trips.length).toBeGreaterThanOrEqual(1);
    });

    it("resets the counter when a chunk is received between timeouts", async () => {
      vi.useFakeTimers();

      // First two attempts time out, third attempt yields a chunk then ends,
      // then two more attempts time out. Without the reset, that would be 4
      // consecutive timeouts and would trip the cap=3 breaker on the 4th
      // attempt. With the reset, only the trailing two count and baseFn is
      // free to be called all 5 times.
      let attempt = 0;
      const baseFn = vi.fn().mockImplementation(() => {
        const thisAttempt = attempt++;
        return {
          [Symbol.asyncIterator]() {
            let yielded = false;
            return {
              async next(): Promise<IteratorResult<unknown>> {
                if (thisAttempt === 2 && !yielded) {
                  yielded = true;
                  return { done: false, value: { text: "ok" } };
                }
                if (thisAttempt === 2 && yielded) {
                  return { done: true, value: undefined };
                }
                return new Promise<IteratorResult<unknown>>(() => {});
              },
            };
          },
        } as AsyncIterable<unknown>;
      });

      const wrapped = streamWithIdleTimeout(baseFn, 50, undefined, {
        maxConsecutiveTimeouts: 3,
      });
      const model = {} as Parameters<typeof baseFn>[0];
      const context = {} as Parameters<typeof baseFn>[1];
      const opts = {} as Parameters<typeof baseFn>[2];

      // Attempt 0: timeout
      // Attempt 1: timeout
      // Attempt 2: chunk arrives, counter resets
      // Attempt 3: timeout
      // Attempt 4: timeout
      for (let i = 0; i < 5; i += 1) {
        try {
          const stream = wrapped(model, context, opts) as AsyncIterable<unknown>;
          const iterator = stream[Symbol.asyncIterator]();
          if (i === 2) {
            // Drain the successful attempt: pull the chunk then the done
            // marker, so the wrapper sees consecutiveTimeouts reset.
            const settled = iterator.next();
            await settled;
            await iterator.next().catch(() => undefined);
          } else {
            const settled = iterator.next().catch(() => undefined);
            await vi.advanceTimersByTimeAsync(50);
            await settled;
          }
        } catch {
          // ignore
        }
      }

      // All 5 attempts reached baseFn because the chunk on attempt 2 reset
      // the breaker before the trailing pair could trip it.
      expect(baseFn).toHaveBeenCalledTimes(5);
    });
  });
});
