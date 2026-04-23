import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sanitizeTempPrefixSegment } from "./bundled-runtime-deps-stage-state.mjs";

const runtimeDepsStagingVersion = 7;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readOptionalUtf8(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return fs.readFileSync(filePath, "utf8");
}

function lstatMtime(filePath) {
  try {
    return fs.lstatSync(filePath).mtimeMs;
  } catch {
    return null;
  }
}

export function createRuntimeDependencyTreeState(nodeModulesDir) {
  if (!fs.existsSync(nodeModulesDir)) {
    return null;
  }
  let entryCount = 0;
  let latestMtimeMs = lstatMtime(nodeModulesDir) ?? 0;
  const visit = (currentPath) => {
    let dirEntries = [];
    try {
      dirEntries = fs.readdirSync(currentPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of dirEntries) {
      const entryPath = path.join(currentPath, entry.name);
      entryCount += 1;
      const entryMtimeMs = lstatMtime(entryPath);
      if (entryMtimeMs != null && entryMtimeMs > latestMtimeMs) {
        latestMtimeMs = entryMtimeMs;
      }
      if (entry.isDirectory()) {
        visit(entryPath);
      }
    }
  };
  visit(nodeModulesDir);
  return {
    entryCount,
    latestMtimeMs,
  };
}

export function createRuntimeDependencyTreeFingerprint(nodeModulesDir) {
  if (!fs.existsSync(nodeModulesDir)) {
    return null;
  }
  const hash = createHash("sha256");
  const visit = (currentPath, relativePath = "") => {
    let dirEntries = [];
    try {
      dirEntries = fs
        .readdirSync(currentPath, { withFileTypes: true })
        .toSorted((left, right) => left.name.localeCompare(right.name));
    } catch {
      return;
    }
    for (const entry of dirEntries) {
      const entryPath = path.join(currentPath, entry.name);
      const entryRelativePath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        hash.update(`d:${entryRelativePath}\n`);
        visit(entryPath, entryRelativePath);
        continue;
      }
      if (entry.isSymbolicLink()) {
        hash.update(`l:${entryRelativePath}:${fs.readlinkSync(entryPath)}\n`);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      hash.update(`f:${entryRelativePath}\n`);
      hash.update(fs.readFileSync(entryPath));
      hash.update("\n");
    }
  };
  visit(nodeModulesDir);
  return hash.digest("hex");
}

export function buildRuntimeDepsStamp(params) {
  const treeState = params.stagedNodeModules
    ? createRuntimeDependencyTreeState(params.nodeModulesDir)
    : null;
  return {
    fingerprint: params.fingerprint,
    generatedAt: new Date().toISOString(),
    stagedNodeModules: params.stagedNodeModules,
    ...(params.stagedNodeModules
      ? {
          nodeModulesTreeFingerprint: createRuntimeDependencyTreeFingerprint(params.nodeModulesDir),
          nodeModulesTreeEntryCount: treeState?.entryCount ?? null,
          nodeModulesTreeLatestMtimeMs: treeState?.latestMtimeMs ?? null,
        }
      : {}),
  };
}

export function resolveLegacyRuntimeDepsStampPath(pluginDir) {
  return path.join(pluginDir, ".openclaw-runtime-deps-stamp.json");
}

export function resolveRuntimeDepsStampPath(repoRoot, pluginId) {
  return path.join(
    repoRoot,
    ".artifacts",
    "bundled-runtime-deps-stamps",
    `${sanitizeTempPrefixSegment(pluginId)}.json`,
  );
}

export function createRuntimeDepsFingerprint(packageJson, pruneConfig, params = {}) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        cheapFingerprint: createRuntimeDepsCheapFingerprint(packageJson, pruneConfig, params),
        rootInstalledRuntimeFingerprint: params.rootInstalledRuntimeFingerprint ?? null,
      }),
    )
    .digest("hex");
}

export function createRuntimeDepsCheapFingerprint(packageJson, pruneConfig, params = {}) {
  const repoRoot = params.repoRoot;
  const lockfilePath =
    typeof repoRoot === "string" && repoRoot.length > 0
      ? path.join(repoRoot, "pnpm-lock.yaml")
      : null;
  const rootLockfile = lockfilePath ? readOptionalUtf8(lockfilePath) : null;
  return createHash("sha256")
    .update(
      JSON.stringify({
        globalPruneDirectories: pruneConfig.globalPruneDirectories,
        globalPruneFilePatterns: pruneConfig.globalPruneFilePatterns.map((pattern) =>
          pattern.toString(),
        ),
        globalPruneSuffixes: pruneConfig.globalPruneSuffixes,
        packageJson,
        pruneRules: [...pruneConfig.pruneRules.entries()],
        rootLockfile,
        version: runtimeDepsStagingVersion,
      }),
    )
    .digest("hex");
}

export function readRuntimeDepsStamp(stampPath) {
  if (!fs.existsSync(stampPath)) {
    return null;
  }
  try {
    return readJson(stampPath);
  } catch {
    return null;
  }
}
