import type { OpenClawConfig } from "openclaw/plugin-sdk/config-types";
import { describe, expect, it } from "vitest";
import type { ResolvedSlackAccount } from "../../accounts.js";
import type { SlackMessageEvent } from "../../types.js";
import { resolveSlackRoutingContext, type SlackRoutingContextDeps } from "./prepare-routing.js";

function buildCtx(overrides?: {
  replyToMode?: "all" | "first" | "off" | "batched";
}): SlackRoutingContextDeps {
  const replyToMode = overrides?.replyToMode ?? "all";
  return {
    cfg: {
      channels: {
        slack: { enabled: true, replyToMode },
      },
    } as OpenClawConfig,
    teamId: "T1",
    threadInheritParent: false,
    threadHistoryScope: "thread",
  };
}

function buildAccount(replyToMode: "all" | "first" | "off" | "batched"): ResolvedSlackAccount {
  return {
    accountId: "default",
    enabled: true,
    botTokenSource: "config",
    appTokenSource: "config",
    userTokenSource: "none",
    config: { replyToMode },
    replyToMode,
  };
}

function buildChannelMessage(overrides?: Partial<SlackMessageEvent>): SlackMessageEvent {
  return {
    channel: "C123",
    channel_type: "channel",
    user: "U1",
    text: "hello",
    ts: "1770408518.451689",
    ...overrides,
  } as SlackMessageEvent;
}

describe("race condition: replyToMode=all room-ish channels", () => {
  it("top-level messages in room-ish channels with replyToMode=all should get distinct thread IDs", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    expect(routing1.sessionKey).toContain(`:thread:${message1Ts}`);
    expect(routing2.sessionKey).toContain(`:thread:${message2Ts}`);
    expect(routing1.sessionKey).not.toBe(routing2.sessionKey);
  });

  it("top-level messages in room-ish channels with replyToMode=off should share the same session key", () => {
    const ctx = buildCtx({ replyToMode: "off" });
    const account = buildAccount("off");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    expect(routing1.sessionKey).toBe(routing2.sessionKey);
    expect(routing1.sessionKey).not.toContain(":thread:");
  });

  it("top-level messages in room-ish channels with replyToMode=first should share the same session key", () => {
    const ctx = buildCtx({ replyToMode: "first" });
    const account = buildAccount("first");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    expect(routing1.sessionKey).toBe(routing2.sessionKey);
    expect(routing1.sessionKey).not.toContain(":thread:");
  });

  it("top-level messages in non-roomish channels (Group DMs) with replyToMode=all should get distinct thread IDs", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts }),
      isDirectMessage: false,
      isGroupDm: true,
      isRoom: false,
      isRoomish: false,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts }),
      isDirectMessage: false,
      isGroupDm: true,
      isRoom: false,
      isRoomish: false,
    });

    expect(routing1.sessionKey).toContain(`:thread:${message1Ts}`);
    expect(routing2.sessionKey).toContain(`:thread:${message2Ts}`);
    expect(routing1.sessionKey).not.toBe(routing2.sessionKey);
  });

  it("top-level messages in room-ish channels with seedTopLevelRoomThread=true should get seeded thread IDs", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const messageTs = "1770408518.451689";

    const routing = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: messageTs }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
      seedTopLevelRoomThread: true,
    });

    expect(routing.sessionKey).toContain(`:thread:${messageTs}`);
  });

  it("top-level messages in DMs should share the same session key regardless of replyToMode", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts }),
      isDirectMessage: true,
      isGroupDm: false,
      isRoom: false,
      isRoomish: false,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts }),
      isDirectMessage: true,
      isGroupDm: false,
      isRoom: false,
      isRoomish: false,
    });

    expect(routing1.sessionKey).toBe(routing2.sessionKey);
    expect(routing1.sessionKey).not.toContain(":thread:");
  });

  it("root message and its thread reply should share the same session key when replyToMode=all", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const rootTs = "1770408518.451689";
    const replyTs = "1770408520.000001";

    const rootRouting = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: rootTs }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    const replyRouting = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({
        ts: replyTs,
        thread_ts: rootTs,
      }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    expect(rootRouting.sessionKey).toBe(replyRouting.sessionKey);
  });

  it("each top-level message should use its own ts as thread_ts for replies", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    expect(routing1.threadContext.messageTs).toBe(message1Ts);
    expect(routing2.threadContext.messageTs).toBe(message2Ts);
    expect(routing1.threadContext.messageThreadId).toBe(message1Ts);
    expect(routing2.threadContext.messageThreadId).toBe(message2Ts);
  });

  it("simulates race: concurrent messages should not cross-contaminate thread contexts", () => {
    const ctx = buildCtx({ replyToMode: "all" });
    const account = buildAccount("all");

    const message1Ts = "1770408518.451689";
    const message2Ts = "1770408520.000001";

    const routing1 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message1Ts, text: "message 1" }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    const routing2 = resolveSlackRoutingContext({
      ctx,
      account,
      message: buildChannelMessage({ ts: message2Ts, text: "message 2" }),
      isDirectMessage: false,
      isGroupDm: false,
      isRoom: true,
      isRoomish: true,
    });

    expect(routing1.threadContext.replyToId).toBe(message1Ts);
    expect(routing2.threadContext.replyToId).toBe(message2Ts);

    expect(routing1.sessionKey).toContain(`:thread:${message1Ts}`);
    expect(routing2.sessionKey).toContain(`:thread:${message2Ts}`);
  });
});
