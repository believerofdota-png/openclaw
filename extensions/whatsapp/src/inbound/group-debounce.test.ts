import { describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../runtime-api.js";
import {
  buildWhatsAppInboundDebounceKey,
  formatBatchedWhatsAppInboundBody,
  resolveWhatsAppGroupDebounceConfig,
} from "./monitor.js";
import type { WebInboundMessage } from "./types.js";

const noop = async () => undefined;

function groupMsg(body: string, overrides: Partial<WebInboundMessage> = {}): WebInboundMessage {
  const senderJid = overrides.senderJid ?? "111@s.whatsapp.net";
  const senderName = overrides.senderName ?? "Abhay";
  return {
    id: overrides.id,
    from: "120363406331109499@g.us",
    conversationId: "120363406331109499@g.us",
    to: "+57711827927237",
    accountId: "default",
    body,
    chatType: "group",
    chatId: "120363406331109499@g.us",
    sender: {
      jid: senderJid,
      e164: overrides.senderE164,
      name: senderName,
    },
    senderJid,
    senderE164: overrides.senderE164,
    senderName,
    sendComposing: noop,
    reply: noop,
    sendMedia: noop,
    ...overrides,
  };
}

describe("WhatsApp group inbound debounce", () => {
  it("resolves conversation-scoped group debounce from config", () => {
    const cfg = {
      channels: {
        whatsapp: {
          groups: {
            "120363406331109499@g.us": {
              debounceScope: "conversation",
              debounceMs: 4500,
            },
          },
        },
      },
    } as unknown as OpenClawConfig;

    expect(
      resolveWhatsAppGroupDebounceConfig({
        cfg,
        accountId: "default",
        msg: groupMsg("shoar wdyt"),
      }),
    ).toEqual({ scope: "conversation", debounceMs: 4500 });
  });

  it("shares a room key across senders only when conversation scope is enabled", () => {
    const conversationCfg = {
      channels: {
        whatsapp: {
          groups: {
            "120363406331109499@g.us": {
              debounceScope: "conversation",
            },
          },
        },
      },
    } as unknown as OpenClawConfig;
    const senderCfg = { channels: { whatsapp: { groups: {} } } } as unknown as OpenClawConfig;
    const abhay = groupMsg("Brodie check this", {
      senderJid: "111@s.whatsapp.net",
      senderName: "Abhay",
    });
    const kavish = groupMsg("oooo", {
      senderJid: "222@s.whatsapp.net",
      senderName: "Kavish",
    });

    expect(
      buildWhatsAppInboundDebounceKey({ cfg: conversationCfg, accountId: "default", msg: abhay }),
    ).toBe(
      buildWhatsAppInboundDebounceKey({ cfg: conversationCfg, accountId: "default", msg: kavish }),
    );
    expect(
      buildWhatsAppInboundDebounceKey({ cfg: senderCfg, accountId: "default", msg: abhay }),
    ).not.toBe(
      buildWhatsAppInboundDebounceKey({ cfg: senderCfg, accountId: "default", msg: kavish }),
    );
  });

  it("keeps direct WhatsApp DMs on sender-scoped debounce", () => {
    const cfg = {
      channels: {
        whatsapp: {
          groups: {
            "*": {
              debounceScope: "conversation",
              debounceMs: 4500,
            },
          },
        },
      },
    } as unknown as OpenClawConfig;
    const direct = {
      ...groupMsg("ask Brodie to check this"),
      from: "+111",
      conversationId: "+111",
      chatType: "direct" as const,
      chatId: "111@s.whatsapp.net",
    };

    expect(resolveWhatsAppGroupDebounceConfig({ cfg, accountId: "default", msg: direct })).toEqual({
      scope: "sender",
    });
    expect(buildWhatsAppInboundDebounceKey({ cfg, accountId: "default", msg: direct })).toBe(
      "default:+111:+111",
    );
  });

  it("labels cross-sender room beats while keeping same-sender fragments compact", () => {
    expect(
      formatBatchedWhatsAppInboundBody([
        groupMsg("secret weapon queue", {
          senderJid: "111@s.whatsapp.net",
          senderName: "Abhay",
        }),
        groupMsg("oooo", {
          senderJid: "222@s.whatsapp.net",
          senderName: "Kavish",
        }),
      ]),
    ).toBe("Abhay: secret weapon queue\nKavish: oooo");

    expect(formatBatchedWhatsAppInboundBody([groupMsg("shoar"), groupMsg("wdyt")])).toBe(
      "shoar\nwdyt",
    );
  });
});
