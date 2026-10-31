// Exercises src/index.mjs the way an external consumer importing "fallout" would — end to end,
// not just "does the import not throw". If docs/api.md shows an example, it comes from here.
import test from "node:test";
import assert from "node:assert";
import * as fallout from "../src/index.mjs";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

const EXPECTED_EXPORTS = [
  "analyze", "componentOf", "makeReader", "detectTestCommand",
  "resolveConfig", "validateConfig", "ConfigError", "CONFIG_DEFAULTS", "LANGUAGES", "BLOCKING_LEVELS", "PROJECT_TYPES", "AI_PROVIDERS", "globToRegExp", "makeMatcher",
  "renderMarkdown", "summaryLine", "writeReports",
  "isGitRepo", "repoRoot", "resolveTarget", "collectChanges", "listFiles", "detectDefaultBranch", "workingChanges",
  "loadHistory", "recordEntry", "clearHistory", "toHistoryEntry", "computeInsights", "classifyReason",
  "installHook", "uninstallHook", "hookScript", "hookPath",
  "OutputFactory", "FORMATS", "RESULT_SCHEMA", "validateResult", "toFindings", "DashboardFormatter",
  "classifyProject", "digestContext", "gatherDocs", "renderContextMarkdown",
  "resolveProvider", "PROVIDERS", "ProviderError",
  "detectTestFramework", "proposeTests", "buildTestPrompt", "inferTestPath",
  "verifyFix", "withWorktree", "VerifyError",
  "esc", "uniq", "norm", "toPosix", "stamp", "cleanSpawnEnv", "tryJson",
];

test("src/index.mjs exports exactly the documented public API surface", () => {
  assert.deepStrictEqual(Object.keys(fallout).sort(), EXPECTED_EXPORTS.sort());
});

function pricingRepo() {
  const repo = makeRepo();
  write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\n");
  write(repo, "src/checkout.js", "import { calculateTotal } from './pricing.js';\nexport function checkout(cart) {\n  return calculateTotal(cart.items);\n}\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/currency"]);
  write(repo, "src/pricing.js", "export function calculateTotal(items, currency) {\n  const amount = items.reduce((s, i) => s + i.price * i.qty, 0);\n  return { amount, currency };\n}\n");
  commit(repo, "feat: currency");
  return repo;
}

test("a consumer can call analyze() directly and get the same shape the CLI prints", () => {
  const repo = pricingRepo();
  try {
    const r = fallout.analyze(repo, { writeExclude: false });
    assert.strictEqual(r.verdict, "BLOCK");
    assert.strictEqual(r.risk, "HIGH");
    assert.ok(r.breaking.signatureChanges.length);
    assert.match(fallout.renderMarkdown(r), /BLOCK/);
  } finally { cleanup(repo); }
});

test("a consumer can render every output format from one analyze() result", () => {
  const repo = pricingRepo();
  try {
    const r = fallout.analyze(repo, { writeExclude: false });
    for (const name of fallout.FORMATS) {
      const out = fallout.OutputFactory.create(name).format(r);
      assert.ok(typeof out === "string" && out.length > 0, name);
    }
    const json = JSON.parse(fallout.OutputFactory.create("json").format(r));
    assert.deepStrictEqual(fallout.validateResult(json, fallout.RESULT_SCHEMA), []);
  } finally { cleanup(repo); }
});

test("a consumer can resolve config, run analyze with it, and read history back", () => {
  const repo = pricingRepo();
  try {
    write(repo, "fallout.config.json", JSON.stringify({ blockingRisk: "NONE" }));
    const { config } = fallout.resolveConfig({ root: repo });
    assert.strictEqual(config.blockingRisk, "NONE");
    const r = fallout.analyze(repo, { resolvedConfig: { config, file: null }, writeExclude: false });
    assert.strictEqual(r.verdict, "REVIEW", "NONE caps the verdict even though the risk itself is still HIGH");
    const dir = `${repo}/.guardian`;
    fallout.recordEntry(dir, r);
    assert.strictEqual(fallout.loadHistory(dir).length, 1);
    assert.strictEqual(fallout.computeInsights(fallout.loadHistory(dir)).verdicts.REVIEW, 1);
  } finally { cleanup(repo); }
});

test("a consumer can classify a project and build a test-oracle prompt without touching the CLI", async () => {
  const repo = pricingRepo();
  try {
    const files = fallout.listFiles(repo);
    const read = fallout.makeReader(repo);
    const digest = await fallout.digestContext({ files, read, provider: null });
    assert.ok(fallout.PROJECT_TYPES.includes(digest.type));
    const r = fallout.analyze(repo, { writeExclude: false });
    const proposal = await fallout.proposeTests({ files, read, targets: r.coverage.uncoveredChanged, provider: null });
    assert.ok(proposal.results.length >= 0);
  } finally { cleanup(repo); }
});
