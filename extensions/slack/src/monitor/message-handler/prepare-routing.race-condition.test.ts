import type { OpenClawConfig } from "openclaw/plugin-sdk/config-types";
import { describe, expect, test } from "vitest";
import { resolveSlackRoutingContext } from "./prepare-routing.js";

const buildDeps = (mode: any) => ({
  ctx: {
    cfg: { channels: { slack: { enabled: true, replyToMode: mode } } } as OpenClawConfig,
    teamId: "T1",
    threadInheritParent: false,
    threadHistoryScope: "thread",
  },
});

const buildAccount = (mode: any) =>
  ({
    accountId: "default",
    config: { replyToMode: mode },
    replyToMode: mode,
  }) as any;

const buildMessage = (params: {
  ts: string;
  thread_ts?: string;
  channel?: string;
  text?: string;
}) =>
  ({
    ts: params.ts,
    thread_ts: params.thread_ts,
    channel: params.channel || "C1",
    text: params.text || "test message",
  }) as any;

describe("Slack Routing Matrix (Race Condition Proof)", () => {
  test.each`
    desc                       | mode       | isRoomish | isGroupDm | isDm     | expectedDistinct | note
    ${"Room-ish with all"}     | ${"all"}   | ${true}   | ${false}  | ${false} | ${true}          | ${"Should have distinct thread-based sessions"}
    ${"Room-ish with off"}     | ${"off"}   | ${true}   | ${false}  | ${false} | ${false}         | ${"Should share channel-wide session"}
    ${"Room-ish with first"}   | ${"first"} | ${true}   | ${false}  | ${false} | ${false}         | ${"Should share channel-wide session"}
    ${"Group DMs with all"}    | ${"all"}   | ${false}  | ${true}   | ${false} | ${true}          | ${"Standard behavior for group DMs"}
    ${"Direct Messages (DMs)"} | ${"all"}   | ${false}  | ${false}  | ${true}  | ${false}         | ${"DMs always share user-based session"}
  `("$desc ($mode)", ({ mode, isRoomish, isGroupDm, isDm, expectedDistinct }) => {
    const { ctx } = buildDeps(mode);
    const account = buildAccount(mode);

    const ts1 = "1770408518.451689";
    const ts2 = "1770408520.000001";

    const commonParams = { ctx, account, isRoom: isRoomish };

    const r1 = resolveSlackRoutingContext({
      ...commonParams,
      message: buildMessage({ ts: ts1 }),
      isRoomish,
      isGroupDm,
      isDirectMessage: isDm,
    });

    const r2 = resolveSlackRoutingContext({
      ...commonParams,
      message: buildMessage({ ts: ts2 }),
      isRoomish,
      isGroupDm,
      isDirectMessage: isDm,
    });

    if (expectedDistinct) {
      expect(r1.sessionKey).not.toBe(r2.sessionKey);
      expect(r1.sessionKey).toContain(`:thread:${ts1}`);
      expect(r2.sessionKey).toContain(`:thread:${ts2}`);
    } else {
      expect(r1.sessionKey).toBe(r2.sessionKey);
      expect(r1.sessionKey).not.toContain(":thread:");
    }
  });

  test("should correctly seed thread context for top-level messages", () => {
    const { ctx } = buildDeps("all");
    const account = buildAccount("all");
    const ts = "12345.678";

    const routing = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildMessage({ ts }),
      isRoomish: true,
      isRoom: true,
      seedTopLevelRoomThread: true,
    });

    expect(routing.threadContext.messageTs).toBe(ts);
    expect(routing.threadContext.messageThreadId).toBe(ts);
    expect(routing.sessionKey).toContain(`:thread:${ts}`);
  });

  test("reply should inherit session from its parent thread", () => {
    const { ctx } = buildDeps("all");
    const account = buildAccount("all");
    const rootTs = "1000.001";
    const replyTs = "1000.005";

    const params = { ctx, account, isRoomish: true, isRoom: true };

    const root = resolveSlackRoutingContext({
      ...params,
      message: buildMessage({ ts: rootTs }),
    });
    const reply = resolveSlackRoutingContext({
      ...params,
      message: buildMessage({ ts: replyTs, thread_ts: rootTs }),
    });

    expect(reply.sessionKey).toBe(root.sessionKey);
  });
});
