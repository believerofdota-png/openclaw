import path from "node:path";
import { fileURLToPath } from "node:url";
import { stageBundledPluginRuntimeDeps } from "../scripts/stage-bundled-plugin-runtime-deps.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default function setupExtensionsRuntimeDeps() {
  stageBundledPluginRuntimeDeps({ cwd: repoRoot });
}
