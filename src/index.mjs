// Public programmatic entry point. Everything the CLI (bin/guardian.mjs) does, this module exposes
// as plain functions, so fallout can be used as a library: `import { analyze } from "fallout"`.
// Stability: these exports are what docs/api.md documents and tests/api.test.mjs exercises end to
// end. Treat removing or renaming one of them as a breaking change to the package itself, the same
// way `analyze()` treats a removed export of any other project's code.

// ---- core analysis engine --------------------------------------------------------------------
export { analyze, componentOf, makeReader, detectTestCommand } from "./core/analyze.mjs";
export { resolveConfig, validateConfig, ConfigError, DEFAULTS as CONFIG_DEFAULTS, LANGUAGES, BLOCKING_LEVELS, PROJECT_TYPES, AI_PROVIDERS, globToRegExp, makeMatcher } from "./core/config.mjs";
export { renderMarkdown, summaryLine, writeReports } from "./core/report.mjs";
export { isGitRepo, repoRoot, resolveTarget, collectChanges, listFiles, detectDefaultBranch, workingChanges } from "./core/git.mjs";
export { loadHistory, recordEntry, clearHistory, toHistoryEntry, computeInsights, classifyReason } from "./core/history.mjs";
export { installHook, uninstallHook, hookScript, hookPath } from "./core/hook.mjs";

// ---- output formats ---------------------------------------------------------------------------
export { OutputFactory, FORMATS, RESULT_SCHEMA, validate as validateResult, toFindings } from "./output/index.mjs";
export { DashboardFormatter } from "./output/dashboard.mjs";

// ---- agents (all optional; none of the above import from here) --------------------------------
export { classifyProject } from "./agents/classify.mjs"; // its PROJECT_TYPES is the same list already exported from ./core/config.mjs above
export { digestContext, gatherDocs, renderContextMarkdown } from "./agents/context-digester.mjs";
export { resolveProvider, PROVIDERS } from "./agents/providers/resolve.mjs";
export { ProviderError } from "./agents/providers/errors.mjs";
export { detectTestFramework, proposeTests, buildTestPrompt, inferTestPath } from "./agents/test-oracle.mjs";
export { verifyFix, withWorktree, VerifyError } from "./agents/fix-verifier.mjs";

// ---- shared utilities ---------------------------------------------------------------------------
export { esc, uniq, norm, toPosix, stamp, cleanSpawnEnv, tryJson } from "./utils/util.mjs";
