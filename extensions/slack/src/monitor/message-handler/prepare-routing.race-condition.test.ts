import type { OpenClawConfig } from "openclaw/plugin-sdk/config-types";
import { describe, expect, test } from "vitest";
import { resolveSlackRoutingContext } from "./prepare-routing.js";

const buildDeps = (mode: "all" | "off" | "first") => ({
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
    desc                       | mode     | isRoom   | isGroupDm | isDm     | expectedDistinct
    ${"Public Channel (Room)"} | ${"all"} | ${true}  | ${false}  | ${false} | ${true}
    ${"Public Channel (Off)"}  | ${"off"} | ${true}  | ${false}  | ${false} | ${false}
    ${"Group DM (MPIM)"}       | ${"all"} | ${false} | ${true}   | ${false} | ${false}
    ${"Direct Message (DM)"}   | ${"all"} | ${false} | ${false}  | ${true}  | ${false}
  `("$desc ($mode)", ({ mode, isRoom, isGroupDm, isDm, expectedDistinct }) => {
    const { ctx } = buildDeps(mode);
    const account = buildAccount(mode);

    const ts1 = "1770408518.451689";
    const ts2 = "1770408520.000001";

    const isRoomish = isRoom || isGroupDm;

    const runRouting = (ts: string) =>
      resolveSlackRoutingContext({
        ctx,
        account,
        message: buildMessage({ ts }),
        isRoom,
        isRoomish,
        isGroupDm,
        isDirectMessage: isDm,
      });

    const r1 = runRouting(ts1);
    const r2 = runRouting(ts2);

    if (expectedDistinct) {
      expect(r1.sessionKey).not.toBe(r2.sessionKey);
      expect(r1.sessionKey).toContain(`:thread:${ts1}`);
    } else {
      expect(r1.sessionKey).toBe(r2.sessionKey);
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
      isGroupDm: false,
      isDirectMessage: false,
      seedTopLevelRoomThread: true,
    });

    expect(routing.threadContext.messageTs).toBe(ts);
    expect(routing.sessionKey).toContain(`:thread:${ts}`);
  });

  test("reply should inherit session from its parent thread", () => {
    const { ctx } = buildDeps("all");
    const account = buildAccount("all");
    const rootTs = "1000.001";
    const replyTs = "1000.005";

    const params = {
      ctx,
      account,
      isRoomish: true,
      isRoom: true,
      isGroupDm: false,
      isDirectMessage: false,
    };

    const root = resolveSlackRoutingContext({
      ...params,
      message: buildMessage({ ts: rootTs }),
      seedTopLevelRoomThread: true,
    });
    const reply = resolveSlackRoutingContext({
      ...params,
      message: buildMessage({ ts: replyTs, thread_ts: rootTs }),
    });

    expect(reply.sessionKey).toBe(root.sessionKey);
  });
});
