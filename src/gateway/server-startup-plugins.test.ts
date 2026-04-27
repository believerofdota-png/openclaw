import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../config/types.openclaw.js";

const resolveAgentWorkspaceDir = vi.hoisted(() => vi.fn(() => "/tmp/workspace"));
const resolveDefaultAgentId = vi.hoisted(() => vi.fn(() => "main"));
const initSubagentRegistry = vi.hoisted(() => vi.fn());
const runChannelPluginStartupMaintenance = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const applyPluginAutoEnable = vi.hoisted(() =>
  vi.fn(({ config }: { config: OpenClawConfig }) => ({ config, changes: [] as string[] })),
);
const resolveConfiguredDeferredChannelPluginIds = vi.hoisted(() => vi.fn(() => [] as string[]));
const resolveGatewayStartupPluginIds = vi.hoisted(() => vi.fn(() => ["discord"]));
const createEmptyPluginRegistry = vi.hoisted(() => vi.fn(() => ({ plugins: [], tools: [] })));
const getActivePluginRegistry = vi.hoisted(() => vi.fn(() => null));
const setActivePluginRegistry = vi.hoisted(() => vi.fn());
const listGatewayMethods = vi.hoisted(() => vi.fn(() => ["ping"]));
const loadGatewayStartupPlugins = vi.hoisted(() =>
  vi.fn(() => ({ pluginRegistry: { plugins: [], tools: [] }, gatewayMethods: ["ping"] })),
);
const runStartupSessionMigration = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("../agents/agent-scope.js", () => ({
  resolveAgentWorkspaceDir,
  resolveDefaultAgentId,
}));

vi.mock("../agents/subagent-registry.js", () => ({
  initSubagentRegistry,
}));

vi.mock("../channels/plugins/lifecycle-startup.js", () => ({
  runChannelPluginStartupMaintenance,
}));

vi.mock("../config/plugin-auto-enable.js", () => ({
  applyPluginAutoEnable,
}));

vi.mock("../plugins/channel-plugin-ids.js", () => ({
  resolveConfiguredDeferredChannelPluginIds,
  resolveGatewayStartupPluginIds,
}));

vi.mock("../plugins/registry.js", () => ({
  createEmptyPluginRegistry,
}));

vi.mock("../plugins/runtime.js", () => ({
  getActivePluginRegistry,
  setActivePluginRegistry,
}));

vi.mock("./server-methods-list.js", () => ({
  listGatewayMethods,
}));

vi.mock("./server-methods.js", () => ({
  coreGatewayHandlers: {},
}));

vi.mock("./server-plugin-bootstrap.js", () => ({
  loadGatewayStartupPlugins,
}));

vi.mock("./server-startup-session-migration.js", () => ({
  runStartupSessionMigration,
}));

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
};

function createDeferred(): Deferred {
  let resolve = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeConfig(): OpenClawConfig {
  return {
    agents: { defaults: {} },
    session: {},
  } as OpenClawConfig;
}

function makeLog() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
}

afterEach(() => {
  delete process.env.OPENCLAW_GATEWAY_FAST_CONFIG;
  delete process.env.OPENCLAW_GATEWAY_STARTUP_TRACE;
  vi.clearAllMocks();
  runChannelPluginStartupMaintenance.mockResolvedValue(undefined);
  runStartupSessionMigration.mockResolvedValue(undefined);
});

describe("prepareGatewayPluginBootstrap", () => {
  it("does not block plugin loading on startup maintenance in fast gateway mode", async () => {
    process.env.OPENCLAW_GATEWAY_FAST_CONFIG = "1";

    const channelDeferred = createDeferred();
    const migrationDeferred = createDeferred();
    runChannelPluginStartupMaintenance.mockReturnValue(channelDeferred.promise);
    runStartupSessionMigration.mockReturnValue(migrationDeferred.promise);

    const { prepareGatewayPluginBootstrap } = await import("./server-startup-plugins.js");
    let settled = false;
    const bootstrapPromise = prepareGatewayPluginBootstrap({
      cfgAtStart: makeConfig(),
      startupRuntimeConfig: makeConfig(),
      minimalTestGateway: false,
      log: makeLog(),
    }).then(() => {
      settled = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(settled).toBe(true);
    expect(loadGatewayStartupPlugins).toHaveBeenCalledOnce();
    expect(runChannelPluginStartupMaintenance).toHaveBeenCalledOnce();
    expect(runStartupSessionMigration).toHaveBeenCalledOnce();

    channelDeferred.resolve();
    migrationDeferred.resolve();
    await bootstrapPromise;
  });

  it("waits for startup maintenance before plugin loading in normal mode", async () => {
    const channelDeferred = createDeferred();
    const migrationDeferred = createDeferred();
    runChannelPluginStartupMaintenance.mockReturnValue(channelDeferred.promise);
    runStartupSessionMigration.mockReturnValue(migrationDeferred.promise);

    const { prepareGatewayPluginBootstrap } = await import("./server-startup-plugins.js");
    let settled = false;
    const bootstrapPromise = prepareGatewayPluginBootstrap({
      cfgAtStart: makeConfig(),
      startupRuntimeConfig: makeConfig(),
      minimalTestGateway: false,
      log: makeLog(),
    }).then(() => {
      settled = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(settled).toBe(false);
    expect(loadGatewayStartupPlugins).not.toHaveBeenCalled();

    channelDeferred.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    expect(loadGatewayStartupPlugins).not.toHaveBeenCalled();

    migrationDeferred.resolve();
    await bootstrapPromise;

    expect(loadGatewayStartupPlugins).toHaveBeenCalledOnce();
    expect(initSubagentRegistry).toHaveBeenCalledOnce();
  });
});
