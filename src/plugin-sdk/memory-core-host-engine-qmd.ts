export {
  extractKeywords,
  isQueryStopWordToken,
} from "../../packages/memory-host-sdk/src/engine-qmd.js";
export {
  buildSessionEntry,
  listSessionFilesForAgent,
  loadDreamingNarrativeTranscriptPathSetForAgent,
  loadSessionTranscriptClassificationForAgent,
  normalizeSessionTranscriptPathForComparison,
  sessionPathForFile,
} from "../../packages/memory-host-sdk/src/engine-qmd.js";
export { parseUsageCountedSessionIdFromFileName } from "../../packages/memory-host-sdk/src/engine-qmd.js";
export { parseQmdQueryJson } from "../../packages/memory-host-sdk/src/engine-qmd.js";
export {
  deriveQmdScopeChannel,
  deriveQmdScopeChatType,
  isQmdScopeAllowed,
} from "../../packages/memory-host-sdk/src/engine-qmd.js";
export {
  checkQmdBinaryAvailability,
  resolveCliSpawnInvocation,
  runCliCommand,
} from "../../packages/memory-host-sdk/src/engine-qmd.js";

export type SessionFileEntry = {
  path: string;
  absPath: string;
  mtimeMs: number;
  size: number;
  hash: string;
  content: string;
  lineMap: number[];
  messageTimestampsMs: number[];
  generatedByDreamingNarrative?: boolean;
  generatedByCronRun?: boolean;
};

export type BuildSessionEntryOptions = {
  generatedByDreamingNarrative?: boolean;
  generatedByCronRun?: boolean;
};

export type SessionTranscriptClassification = {
  dreamingNarrativeTranscriptPaths: ReadonlySet<string>;
  cronRunTranscriptPaths: ReadonlySet<string>;
};

export type QmdQueryResult = {
  docid?: string;
  score?: number;
  collection?: string;
  file?: string;
  snippet?: string;
  body?: string;
  startLine?: number;
  endLine?: number;
};
