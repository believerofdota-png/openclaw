import path from "node:path";
import { acpxExtensionTestRoots } from "./vitest.extension-acpx-paths.mjs";
import { loadPatternListFromEnv } from "./vitest.pattern-file.ts";
import { createScopedVitestConfig } from "./vitest.scoped-config.ts";
import { repoRoot } from "./vitest.shared.config.ts";

export function loadIncludePatternsFromEnv(
  env: Record<string, string | undefined> = process.env,
): string[] | null {
  return loadPatternListFromEnv("OPENCLAW_VITEST_INCLUDE_FILE", env);
}

export function createExtensionAcpxVitestConfig(
  env: Record<string, string | undefined> = process.env,
) {
  return createScopedVitestConfig(
    loadIncludePatternsFromEnv(env) ?? acpxExtensionTestRoots.map((root) => `${root}/**/*.test.ts`),
    {
      dir: "extensions",
      env,
      name: "extension-acpx",
      passWithNoTests: true,
      resolveAliases: [
        {
          find: "@agentclientprotocol/claude-agent-acp",
          replacement: path.join(
            repoRoot,
            "node_modules",
            "@agentclientprotocol",
            "claude-agent-acp",
            "dist",
            "lib.js",
          ),
        },
        {
          find: "acpx/runtime",
          replacement: path.join(repoRoot, "node_modules", "acpx", "dist", "runtime.js"),
        },
      ],
      setupFiles: ["test/setup.extensions.ts"],
    },
  );
}

export default createExtensionAcpxVitestConfig();
