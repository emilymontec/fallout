import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { validateConfig, resolveConfig, makeMatcher, globToRegExp, blockThreshold, ConfigError, DEFAULTS } from "../src/core/config.mjs";

const withDir = (fn) => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-cfg-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const writeCfg = (dir, obj) => writeFileSync(path.join(dir, "fallout.config.json"), typeof obj === "string" ? obj : JSON.stringify(obj));

test("validateConfig accepts the documented example", () => {
  assert.deepStrictEqual(validateConfig({
    ignorePatterns: ["node_modules", "dist", ".next"], languages: ["javascript", "python"], blockingRisk: "HIGH",
    customRules: { apiFiles: ["src/api/*"], coreFiles: ["src/core/*"] },
  }), []);
});

test("validateConfig reports unknown keys, wrong types and bad values with the key name", () => {
  const errors = validateConfig({ ignorePattern: [], languages: ["cobol"], blockingRisk: "LOW", ignorePatterns: "dist", customRules: { apiFile: [] } });
  const all = errors.join("\n");
  assert.match(all, /unknown key "ignorePattern"/);
  assert.match(all, /unknown language "cobol"/);
  assert.match(all, /"blockingRisk" must be one of/);
  assert.match(all, /"ignorePatterns" must be an array/);
  assert.match(all, /customRules\.apiFile/);
  assert.ok(validateConfig([]).length === 1 && validateConfig(null).length === 1);
});

test("globs: bare names and extensions match at any depth, patterns with a slash are anchored", () => {
  const m = makeMatcher(["dist", "*.snap", "src/api/*", "docs/", "**/generated/**", "file?.js"]);
  assert.ok(m("dist/app.js"));
  assert.ok(m("packages/ui/dist/app.js"));
  assert.ok(m("tests/__snapshots__/a.snap"));
  assert.ok(m("src/api/users.js"));
  assert.ok(m("src/api/v1/users.js"), "a pattern that matches a folder also matches its content");
  assert.ok(!m("lib/src/api/users.js"), "src/api/* is anchored to the repo root");
  assert.ok(m("docs/guide.md"));
  assert.ok(m("a/b/generated/x.ts"));
  assert.ok(m("file1.js") && !m("file12.js"));
  assert.ok(!m("src/core/analyze.mjs"));
});

test("an empty matcher never matches; globToRegExp escapes regex metacharacters", () => {
  assert.strictEqual(makeMatcher([])("anything"), false);
  assert.ok(globToRegExp("a+b(1).js").test("a+b(1).js"));
  assert.ok(!globToRegExp("a.js").test("aXjs"));
});

test("resolveConfig with no file returns the defaults", () => withDir((dir) => {
  const { config, file, sources } = resolveConfig({ root: dir });
  assert.deepStrictEqual(config, JSON.parse(JSON.stringify(DEFAULTS)));
  assert.strictEqual(file, null);
  assert.ok(Object.values(sources).every((s) => s === "default"));
}));

test("precedence: CLI > config file > defaults", () => withDir((dir) => {
  writeCfg(dir, { blockingRisk: "MEDIUM", ignorePatterns: ["a", "b"], languages: ["python"] });
  const fromFile = resolveConfig({ root: dir });
  assert.strictEqual(fromFile.config.blockingRisk, "MEDIUM");
  assert.deepStrictEqual(fromFile.config.ignorePatterns, ["a", "b"]);
  assert.strictEqual(fromFile.sources.blockingRisk, "file");
  assert.strictEqual(fromFile.sources["customRules.apiFiles"], "default");

  const withCli = resolveConfig({ root: dir, cli: { blockingRisk: "high", ignorePatterns: ["c"] } });
  assert.strictEqual(withCli.config.blockingRisk, "HIGH");
  assert.deepStrictEqual(withCli.config.ignorePatterns, ["c"], "CLI arrays replace, they do not merge");
  assert.deepStrictEqual(withCli.config.languages, ["python"], "untouched keys keep the file value");
  assert.deepStrictEqual([withCli.sources.blockingRisk, withCli.sources.ignorePatterns, withCli.sources.languages], ["cli", "cli", "file"]);
}));

test("--no-config (config: false) ignores the file; --config points to another file", () => withDir((dir) => {
  writeCfg(dir, { blockingRisk: "MEDIUM" });
  assert.strictEqual(resolveConfig({ root: dir, cli: { config: false } }).config.blockingRisk, "HIGH");
  const other = path.join(dir, "other.json");
  writeFileSync(other, JSON.stringify({ blockingRisk: "NONE" }));
  assert.strictEqual(resolveConfig({ root: dir, cli: { config: other } }).config.blockingRisk, "NONE");
}));

test("broken configuration fails loudly with ConfigError, never silently falls back", () => withDir((dir) => {
  writeCfg(dir, "{ not json");
  assert.throws(() => resolveConfig({ root: dir }), (e) => e instanceof ConfigError && /not valid JSON/.test(e.message));
  writeCfg(dir, { blockingRisk: "SOMETIMES" });
  assert.throws(() => resolveConfig({ root: dir }), (e) => e instanceof ConfigError && /blockingRisk/.test(e.message));
  assert.throws(() => resolveConfig({ root: dir, cli: { config: path.join(dir, "missing.json") } }), /config file not found/);
  assert.throws(() => resolveConfig({ root: dir, cli: { config: false, languages: ["cobol"] } }), /unknown language/);
}));

test("blockThreshold maps the level to the numeric risk that blocks", () => {
  assert.strictEqual(blockThreshold("HIGH"), 2);
  assert.strictEqual(blockThreshold("MEDIUM"), 1);
  assert.strictEqual(blockThreshold("NONE"), Infinity);
});
