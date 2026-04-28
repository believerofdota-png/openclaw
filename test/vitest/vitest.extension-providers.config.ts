import path from "node:path";
import { providerExtensionTestRoots } from "./vitest.extension-provider-paths.mjs";
import { loadPatternListFromEnv } from "./vitest.pattern-file.ts";
import { createScopedVitestConfig } from "./vitest.scoped-config.ts";
import { repoRoot } from "./vitest.shared.config.ts";

export function loadIncludePatternsFromEnv(
  env: Record<string, string | undefined> = process.env,
): string[] | null {
  return loadPatternListFromEnv("OPENCLAW_VITEST_INCLUDE_FILE", env);
}

export function createExtensionProvidersVitestConfig(
  env: Record<string, string | undefined> = process.env,
) {
  return createScopedVitestConfig(
    loadIncludePatternsFromEnv(env) ??
      providerExtensionTestRoots.map((root) => `${root}/**/*.test.ts`),
    {
      dir: "extensions",
      env,
      name: "extension-providers",
      passWithNoTests: true,
      resolveAliases: [
        {
          find: "node-edge-tts/dist/drm",
          replacement: path.join(repoRoot, "node_modules", "node-edge-tts", "dist", "drm.js"),
        },
        {
          find: "node-edge-tts/dist/drm.js",
          replacement: path.join(repoRoot, "node_modules", "node-edge-tts", "dist", "drm.js"),
        },
        {
          find: "node-edge-tts",
          replacement: path.join(repoRoot, "node_modules", "node-edge-tts", "dist", "edge-tts.js"),
        },
      ],
      setupFiles: ["test/setup.extensions.ts"],
    },
  );
}

export default createExtensionProvidersVitestConfig();
