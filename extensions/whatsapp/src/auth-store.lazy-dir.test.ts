import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_ACCOUNT_ID } from "openclaw/plugin-sdk/routing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("WA_WEB_AUTH_DIR lazy resolution", () => {
  let envSnapshot: { restore: () => void };

  beforeEach(() => {
    const keys = ["OPENCLAW_STATE_DIR", "OPENCLAW_OAUTH_DIR"] as const;
    const previous = new Map<(typeof keys)[number], string | undefined>();
    for (const key of keys) {
      previous.set(key, process.env[key]);
    }
    envSnapshot = {
      restore: () => {
        for (const key of keys) {
          const value = previous.get(key);
          if (value === undefined) {
            delete process.env[key];
          } else {
            process.env[key] = value;
          }
        }
      },
    };
  });

  afterEach(() => {
    envSnapshot.restore();
    vi.resetModules();
  });

  it("stringifies to credentials under OPENCLAW_STATE_DIR after import", async () => {
    const isolated = fs.mkdtempSync(path.join(os.tmpdir(), "openclaw-wa-profile-"));
    try {
      process.env.OPENCLAW_STATE_DIR = isolated;
      delete process.env.OPENCLAW_OAUTH_DIR;

      vi.resetModules();
      const { WA_WEB_AUTH_DIR } = await import("./auth-store.js");
      const expected = path.join(isolated, "credentials", "whatsapp", DEFAULT_ACCOUNT_ID);
      expect(String(WA_WEB_AUTH_DIR as unknown)).toBe(expected);
    } finally {
      fs.rmSync(isolated, { recursive: true, force: true });
    }
  });

  it("listWhatsAppAuthDirs stays aligned with the lazy default web auth dir", async () => {
    const isolated = fs.mkdtempSync(path.join(os.tmpdir(), "openclaw-wa-list-"));
    try {
      process.env.OPENCLAW_STATE_DIR = isolated;
      delete process.env.OPENCLAW_OAUTH_DIR;

      vi.resetModules();
      const { WA_WEB_AUTH_DIR } = await import("./auth-store.js");
      const { listWhatsAppAuthDirs } = await import("./accounts.js");
      const dirs = listWhatsAppAuthDirs({});
      expect(dirs).toContain(String(WA_WEB_AUTH_DIR as unknown));
      expect(dirs).toContain(path.join(isolated, "credentials"));
    } finally {
      fs.rmSync(isolated, { recursive: true, force: true });
    }
  });
});
