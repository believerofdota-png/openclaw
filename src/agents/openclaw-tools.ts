import type { OpenClawConfig } from "../config/types.openclaw.js";
import { callGateway } from "../gateway/call.js";
import { isEmbeddedMode } from "../infra/embedded-mode.js";
import { getActiveRuntimeWebToolsMetadata } from "../secrets/runtime.js";
import { normalizeDeliveryContext } from "../utils/delivery-context.js";
import type { GatewayMessageChannel } from "../utils/message-channel.js";
import { resolveAgentWorkspaceDir, resolveSessionAgentIds } from "./agent-scope.js";
import { resolveOpenClawPluginToolsForOptions } from "./openclaw-plugin-tools.js";
import { applyNodesToolWorkspaceGuard } from "./openclaw-tools.nodes-workspace-guard.js";
import {
  collectPresentOpenClawTools,
  isUpdatePlanToolEnabledForOpenClawTools,
} from "./openclaw-tools.registration.js";
import type { SandboxFsBridge } from "./sandbox/fs-bridge.js";
import type { SpawnedToolContext } from "./spawned-context.js";
import type { ToolFsPolicy } from "./tool-fs-policy.js";
import { normalizeToolName } from "./tool-policy.js";
import { createAgentsListTool } from "./tools/agents-list-tool.js";
import { createCanvasTool } from "./tools/canvas-tool.js";
import type { AnyAgentTool } from "./tools/common.js";
import { createCronTool } from "./tools/cron-tool.js";
import { createEmbeddedCallGateway } from "./tools/embedded-gateway-stub.js";
import { createGatewayTool } from "./tools/gateway-tool.js";
import { createImageGenerateTool } from "./tools/image-generate-tool.js";
import { createImageTool } from "./tools/image-tool.js";
import { createMessageTool } from "./tools/message-tool.js";
import { createMusicGenerateTool } from "./tools/music-generate-tool.js";
import { createNodesTool } from "./tools/nodes-tool.js";
import { createPdfTool } from "./tools/pdf-tool.js";
import { createSessionStatusTool } from "./tools/session-status-tool.js";
import { createSessionsHistoryTool } from "./tools/sessions-history-tool.js";
import { createSessionsListTool } from "./tools/sessions-list-tool.js";
import { createSessionsSendTool } from "./tools/sessions-send-tool.js";
import { createSessionsSpawnTool } from "./tools/sessions-spawn-tool.js";
import { createSessionsYieldTool } from "./tools/sessions-yield-tool.js";
import { createSubagentsTool } from "./tools/subagents-tool.js";
import { createTtsTool } from "./tools/tts-tool.js";
import { createUpdatePlanTool } from "./tools/update-plan-tool.js";
import { createVideoGenerateTool } from "./tools/video-generate-tool.js";
import { createWebFetchTool, createWebSearchTool } from "./tools/web-tools.js";
import { resolveWorkspaceRoot } from "./workspace-dir.js";

type OpenClawToolsDeps = {
  callGateway: typeof callGateway;
  config?: OpenClawConfig;
};

const defaultOpenClawToolsDeps: OpenClawToolsDeps = {
  callGateway,
};

let openClawToolsDeps: OpenClawToolsDeps = defaultOpenClawToolsDeps;

function normalizeRuntimeToolsAllow(names?: readonly string[]): Set<string> | undefined {
  const normalized = new Set((names ?? []).map((name) => normalizeToolName(name)).filter(Boolean));
  return normalized.size > 0 ? normalized : undefined;
}

function isRuntimeToolAllowed(allowlist: Set<string> | undefined, name: string): boolean {
  return !allowlist || allowlist.has(normalizeToolName(name));
}

export function createOpenClawTools(
  options?: {
    sandboxBrowserBridgeUrl?: string;
    allowHostBrowserControl?: boolean;
    agentSessionKey?: string;
    agentChannel?: GatewayMessageChannel;
    agentAccountId?: string;
    /** Delivery target for topic/thread routing. */
    agentTo?: string;
    /** Thread/topic identifier for routing replies to the originating thread. */
    agentThreadId?: string | number;
    agentDir?: string;
    sandboxRoot?: string;
    sandboxContainerWorkdir?: string;
    sandboxFsBridge?: SandboxFsBridge;
    fsPolicy?: ToolFsPolicy;
    sandboxed?: boolean;
    config?: OpenClawConfig;
    pluginToolAllowlist?: string[];
    /** Current channel ID for auto-threading. */
    currentChannelId?: string;
    /** Current thread timestamp for auto-threading. */
    currentThreadTs?: string;
    /** Current inbound message id for action fallbacks. */
    currentMessageId?: string | number;
    /** Reply-to mode for auto-threading. */
    replyToMode?: "off" | "first" | "all" | "batched";
    /** Mutable ref to track if a reply was sent (for "first" mode). */
    hasRepliedRef?: { value: boolean };
    /** If true, the model has native vision capability */
    modelHasVision?: boolean;
    /** Active model provider for provider-specific tool gating. */
    modelProvider?: string;
    /** Active model id for provider/model-specific tool gating. */
    modelId?: string;
    /** If true, nodes action="invoke" can call media-returning commands directly. */
    allowMediaInvokeCommands?: boolean;
    /** Explicit agent ID override for cron/hook sessions. */
    requesterAgentIdOverride?: string;
    /** Restrict the cron tool to self-removing this active cron job. */
    cronSelfRemoveOnlyJobId?: string;
    /** Require explicit message targets (no implicit last-route sends). */
    requireExplicitMessageTarget?: boolean;
    /** If true, omit the message tool from the tool list. */
    disableMessageTool?: boolean;
    /** If true, skip plugin tool resolution and return only shipped core tools. */
    disablePluginTools?: boolean;
    /** Internal optimization hint: construct only tools that can survive runtime toolsAllow. */
    runtimeToolsAllow?: string[];
    /** Trusted sender id from inbound context (not tool args). */
    requesterSenderId?: string | null;
    /** Whether the requesting sender is an owner. */
    senderIsOwner?: boolean;
    /** Ephemeral session UUID — regenerated on /new and /reset. */
    sessionId?: string;
    /**
     * Workspace directory to pass to spawned subagents for inheritance.
     * Defaults to workspaceDir. Use this to pass the actual agent workspace when the
     * session itself is running in a copied-workspace sandbox (`ro` or `none`) so
     * subagents inherit the real workspace path instead of the sandbox copy.
     */
    spawnWorkspaceDir?: string;
    /** Callback invoked when sessions_yield tool is called. */
    onYield?: (message: string) => Promise<void> | void;
    /** Allow plugin tools for this tool set to late-bind the gateway subagent. */
    allowGatewaySubagentBinding?: boolean;
  } & SpawnedToolContext,
): AnyAgentTool[] {
  const runtimeToolsAllow = normalizeRuntimeToolsAllow(options?.runtimeToolsAllow);
  const resolvedConfig = options?.config ?? openClawToolsDeps.config;
  const { sessionAgentId } = resolveSessionAgentIds({
    sessionKey: options?.agentSessionKey,
    config: resolvedConfig,
    agentId: options?.requesterAgentIdOverride,
  });
  // Fall back to the session agent workspace so plugin loading stays workspace-stable
  // even when a caller forgets to thread workspaceDir explicitly.
  const inferredWorkspaceDir =
    options?.workspaceDir || !resolvedConfig
      ? undefined
      : resolveAgentWorkspaceDir(resolvedConfig, sessionAgentId);
  const workspaceDir = resolveWorkspaceRoot(options?.workspaceDir ?? inferredWorkspaceDir);
  const spawnWorkspaceDir = resolveWorkspaceRoot(
    options?.spawnWorkspaceDir ?? options?.workspaceDir ?? inferredWorkspaceDir,
  );
  const deliveryContext = normalizeDeliveryContext({
    channel: options?.agentChannel,
    to: options?.agentTo,
    accountId: options?.agentAccountId,
    threadId: options?.agentThreadId,
  });
  const runtimeWebTools =
    isRuntimeToolAllowed(runtimeToolsAllow, "web_search") ||
    isRuntimeToolAllowed(runtimeToolsAllow, "web_fetch")
      ? getActiveRuntimeWebToolsMetadata()
      : undefined;
  const sandbox =
    options?.sandboxRoot && options?.sandboxFsBridge
      ? { root: options.sandboxRoot, bridge: options.sandboxFsBridge }
      : undefined;
  const imageTool =
    options?.agentDir?.trim() && isRuntimeToolAllowed(runtimeToolsAllow, "image")
      ? createImageTool({
          config: options?.config,
          agentDir: options.agentDir,
          workspaceDir,
          sandbox,
          fsPolicy: options?.fsPolicy,
          modelHasVision: options?.modelHasVision,
        })
      : null;
  const imageGenerateTool = isRuntimeToolAllowed(runtimeToolsAllow, "image_generate")
    ? createImageGenerateTool({
        config: options?.config,
        agentDir: options?.agentDir,
        workspaceDir,
        sandbox,
        fsPolicy: options?.fsPolicy,
      })
    : null;
  const videoGenerateTool = isRuntimeToolAllowed(runtimeToolsAllow, "video_generate")
    ? createVideoGenerateTool({
        config: options?.config,
        agentDir: options?.agentDir,
        agentSessionKey: options?.agentSessionKey,
        requesterOrigin: deliveryContext ?? undefined,
        workspaceDir,
        sandbox,
        fsPolicy: options?.fsPolicy,
      })
    : null;
  const musicGenerateTool = isRuntimeToolAllowed(runtimeToolsAllow, "music_generate")
    ? createMusicGenerateTool({
        config: options?.config,
        agentDir: options?.agentDir,
        agentSessionKey: options?.agentSessionKey,
        requesterOrigin: deliveryContext ?? undefined,
        workspaceDir,
        sandbox,
        fsPolicy: options?.fsPolicy,
      })
    : null;
  const pdfTool =
    options?.agentDir?.trim() && isRuntimeToolAllowed(runtimeToolsAllow, "pdf")
      ? createPdfTool({
          config: options?.config,
          agentDir: options.agentDir,
          workspaceDir,
          sandbox,
          fsPolicy: options?.fsPolicy,
        })
      : null;
  const webSearchTool = isRuntimeToolAllowed(runtimeToolsAllow, "web_search")
    ? createWebSearchTool({
        config: options?.config,
        sandboxed: options?.sandboxed,
        runtimeWebSearch: runtimeWebTools?.search,
      })
    : null;
  const webFetchTool = isRuntimeToolAllowed(runtimeToolsAllow, "web_fetch")
    ? createWebFetchTool({
        config: options?.config,
        sandboxed: options?.sandboxed,
        runtimeWebFetch: runtimeWebTools?.fetch,
      })
    : null;
  const messageTool =
    options?.disableMessageTool || !isRuntimeToolAllowed(runtimeToolsAllow, "message")
      ? null
      : createMessageTool({
          agentAccountId: options?.agentAccountId,
          agentSessionKey: options?.agentSessionKey,
          sessionId: options?.sessionId,
          config: options?.config,
          currentChannelId: options?.currentChannelId,
          currentChannelProvider: options?.agentChannel,
          currentThreadTs: options?.currentThreadTs,
          currentMessageId: options?.currentMessageId,
          replyToMode: options?.replyToMode,
          hasRepliedRef: options?.hasRepliedRef,
          sandboxRoot: options?.sandboxRoot,
          requireExplicitTarget: options?.requireExplicitMessageTarget,
          requesterSenderId: options?.requesterSenderId ?? undefined,
          senderIsOwner: options?.senderIsOwner,
        });
  const nodesTool = isRuntimeToolAllowed(runtimeToolsAllow, "nodes")
    ? applyNodesToolWorkspaceGuard(
        createNodesTool({
          agentSessionKey: options?.agentSessionKey,
          agentChannel: options?.agentChannel,
          agentAccountId: options?.agentAccountId,
          currentChannelId: options?.currentChannelId,
          currentThreadTs: options?.currentThreadTs,
          config: options?.config,
          modelHasVision: options?.modelHasVision,
          allowMediaInvokeCommands: options?.allowMediaInvokeCommands,
        }),
        {
          fsPolicy: options?.fsPolicy,
          sandboxContainerWorkdir: options?.sandboxContainerWorkdir,
          sandboxRoot: options?.sandboxRoot,
          workspaceDir,
        },
      )
    : null;
  const embedded = isEmbeddedMode();
  const effectiveCallGateway = embedded
    ? createEmbeddedCallGateway()
    : openClawToolsDeps.callGateway;
  const tools: AnyAgentTool[] = [
    ...(embedded
      ? []
      : collectPresentOpenClawTools([
          isRuntimeToolAllowed(runtimeToolsAllow, "canvas")
            ? createCanvasTool({ config: options?.config })
            : null,
          nodesTool,
          isRuntimeToolAllowed(runtimeToolsAllow, "cron")
            ? createCronTool({
                agentSessionKey: options?.agentSessionKey,
                currentDeliveryContext: {
                  channel: options?.agentChannel,
                  to: options?.currentChannelId ?? options?.agentTo,
                  accountId: options?.agentAccountId,
                  threadId: options?.currentThreadTs ?? options?.agentThreadId,
                },
                ...(options?.cronSelfRemoveOnlyJobId
                  ? { selfRemoveOnlyJobId: options.cronSelfRemoveOnlyJobId }
                  : {}),
              })
            : null,
        ])),
    ...(!embedded && messageTool ? [messageTool] : []),
    ...collectPresentOpenClawTools([
      isRuntimeToolAllowed(runtimeToolsAllow, "tts")
        ? createTtsTool({
            agentChannel: options?.agentChannel,
            config: resolvedConfig,
            agentId: sessionAgentId,
            agentAccountId: options?.agentAccountId,
          })
        : null,
    ]),
    ...collectPresentOpenClawTools([imageGenerateTool, musicGenerateTool, videoGenerateTool]),
    ...(embedded
      ? []
      : collectPresentOpenClawTools([
          isRuntimeToolAllowed(runtimeToolsAllow, "gateway")
            ? createGatewayTool({
                agentSessionKey: options?.agentSessionKey,
                config: options?.config,
              })
            : null,
        ])),
    ...collectPresentOpenClawTools([
      isRuntimeToolAllowed(runtimeToolsAllow, "agents_list")
        ? createAgentsListTool({
            agentSessionKey: options?.agentSessionKey,
            requesterAgentIdOverride: options?.requesterAgentIdOverride,
          })
        : null,
    ]),
    ...(isUpdatePlanToolEnabledForOpenClawTools({
      config: resolvedConfig,
      agentSessionKey: options?.agentSessionKey,
      agentId: options?.requesterAgentIdOverride,
      modelProvider: options?.modelProvider,
      modelId: options?.modelId,
    }) && isRuntimeToolAllowed(runtimeToolsAllow, "update_plan")
      ? [createUpdatePlanTool()]
      : []),
    ...collectPresentOpenClawTools([
      isRuntimeToolAllowed(runtimeToolsAllow, "sessions_list")
        ? createSessionsListTool({
            agentSessionKey: options?.agentSessionKey,
            sandboxed: options?.sandboxed,
            config: resolvedConfig,
            callGateway: effectiveCallGateway,
          })
        : null,
      isRuntimeToolAllowed(runtimeToolsAllow, "sessions_history")
        ? createSessionsHistoryTool({
            agentSessionKey: options?.agentSessionKey,
            sandboxed: options?.sandboxed,
            config: resolvedConfig,
            callGateway: effectiveCallGateway,
          })
        : null,
    ]),
    ...(embedded
      ? []
      : collectPresentOpenClawTools([
          isRuntimeToolAllowed(runtimeToolsAllow, "sessions_send")
            ? createSessionsSendTool({
                agentSessionKey: options?.agentSessionKey,
                agentChannel: options?.agentChannel,
                sandboxed: options?.sandboxed,
                config: resolvedConfig,
                callGateway: openClawToolsDeps.callGateway,
              })
            : null,
          isRuntimeToolAllowed(runtimeToolsAllow, "sessions_spawn")
            ? createSessionsSpawnTool({
                agentSessionKey: options?.agentSessionKey,
                agentChannel: options?.agentChannel,
                agentAccountId: options?.agentAccountId,
                agentTo: options?.agentTo,
                agentThreadId: options?.agentThreadId,
                agentGroupId: options?.agentGroupId,
                agentGroupChannel: options?.agentGroupChannel,
                agentGroupSpace: options?.agentGroupSpace,
                agentMemberRoleIds: options?.agentMemberRoleIds,
                sandboxed: options?.sandboxed,
                config: resolvedConfig,
                requesterAgentIdOverride: options?.requesterAgentIdOverride,
                workspaceDir: spawnWorkspaceDir,
              })
            : null,
        ])),
    ...collectPresentOpenClawTools([
      isRuntimeToolAllowed(runtimeToolsAllow, "sessions_yield")
        ? createSessionsYieldTool({
            sessionId: options?.sessionId,
            onYield: options?.onYield,
          })
        : null,
      isRuntimeToolAllowed(runtimeToolsAllow, "subagents")
        ? createSubagentsTool({
            agentSessionKey: options?.agentSessionKey,
          })
        : null,
      isRuntimeToolAllowed(runtimeToolsAllow, "session_status")
        ? createSessionStatusTool({
            agentSessionKey: options?.agentSessionKey,
            config: resolvedConfig,
            sandboxed: options?.sandboxed,
          })
        : null,
    ]),
    ...collectPresentOpenClawTools([webSearchTool, webFetchTool, imageTool, pdfTool]),
  ];

  if (options?.disablePluginTools) {
    return tools;
  }

  const wrappedPluginTools = resolveOpenClawPluginToolsForOptions({
    options,
    resolvedConfig,
    existingToolNames: new Set(tools.map((tool) => tool.name)),
  });

  return [...tools, ...wrappedPluginTools];
}

export const __testing = {
  setDepsForTest(overrides?: Partial<OpenClawToolsDeps>) {
    openClawToolsDeps = overrides
      ? {
          ...defaultOpenClawToolsDeps,
          ...overrides,
        }
      : defaultOpenClawToolsDeps;
  },
};
