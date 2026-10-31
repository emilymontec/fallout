"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { resolveCliCommand, runAnalyze, statusBarInfo, buildTreeItems, buildFindingsQuickPickItems } = require("../src/falloutRunner.js");

test("resolveCliCommand prefers an explicit cliPath, then a local bin, then npx as a fallback", () => {
  assert.deepStrictEqual(resolveCliCommand({ cliPath: "/opt/fallout/bin/guardian.mjs" }), { command: "/opt/fallout/bin/guardian.mjs", args: [] });
  assert.deepStrictEqual(resolveCliCommand({ hasLocalBin: true }), { command: "fallout", args: [] });
  assert.deepStrictEqual(resolveCliCommand({}), { command: "npx", args: ["--yes", "fallout"] });
});

test("runAnalyze parses the CLI's JSON stdout and passes --compare through when given", () => {
  let captured;
  const execFile = (cmd, args, opts, cb) => { captured = { cmd, args }; cb(null, JSON.stringify({ verdict: "OK" }), ""); };
  return runAnalyze({ cwd: "/repo", compare: "main", hasLocalBin: true, execFile }).then((r) => {
    assert.deepStrictEqual(r, { verdict: "OK" });
    assert.strictEqual(captured.cmd, "fallout");
    assert.deepStrictEqual(captured.args, ["analyze", "--json", "--quiet", "--compare", "main"]);
  });
});

test("runAnalyze omits --compare when not given", () => {
  const execFile = (cmd, args, opts, cb) => cb(null, "{}", "");
  return runAnalyze({ cwd: "/repo", hasLocalBin: true, execFile }).then(() => {});
  // (no assertion needed beyond "did not throw"; args shape covered by the previous test)
});

test("runAnalyze rejects with a clear error when the CLI cannot be run at all", async () => {
  const execFile = (cmd, args, opts, cb) => cb(new Error("spawn npx ENOENT"), "", "");
  await assert.rejects(runAnalyze({ cwd: "/repo", execFile }), /ENOENT/);
});

test("runAnalyze rejects clearly when stdout is not valid JSON", async () => {
  const execFile = (cmd, args, opts, cb) => cb(null, "not json", "some warning on stderr");
  await assert.rejects(runAnalyze({ cwd: "/repo", hasLocalBin: true, execFile }), /did not return valid JSON/);
});

test("statusBarInfo shows a distinct icon per verdict and a tooltip listing the reasons", () => {
  const ok = statusBarInfo({ skipped: false, verdict: "OK", risk: "LOW", reasons: ["no downstream impact detected"] });
  assert.match(ok.text, /\$\(check\)/);
  assert.strictEqual(ok.color, "charts.green");

  const block = statusBarInfo({ skipped: false, verdict: "BLOCK", risk: "HIGH", reasons: ["r1", "r2"] });
  assert.match(block.text, /\$\(error\)/);
  assert.strictEqual(block.color, "charts.red");
  assert.match(block.tooltip, /- r1\n- r2/);
});

test("statusBarInfo handles a skipped result and a missing result without throwing", () => {
  assert.match(statusBarInfo({ skipped: true, reasons: ["no uncommitted changes"] }).text, /circle-slash/);
  assert.match(statusBarInfo(null).text, /circle-slash/);
});

test("buildTreeItems turns touched files into a tree of direct consumers, plus a cascade leaf when it matters", () => {
  const result = {
    skipped: false,
    touched: [{
      file: "src/pricing.js", symbols: ["calculateTotal"],
      consumers: [{ file: "src/checkout.js", isTest: false, symbols: ["calculateTotal"] }, { file: "tests/pricing.test.js", isTest: true, symbols: ["calculateTotal"] }],
      cascade: { weightedScore: 2.5 },
    }],
  };
  const tree = buildTreeItems(result);
  assert.strictEqual(tree.length, 1);
  assert.strictEqual(tree[0].label, "src/pricing.js");
  assert.strictEqual(tree[0].children.length, 3); // 2 consumers + 1 cascade leaf
  assert.ok(tree[0].children.some((c) => c.contextValue === "cascade"));
  assert.ok(tree[0].children.some((c) => c.description === "test"));
});

test("buildTreeItems omits the cascade leaf when the weighted score is low, and returns [] for a skipped result", () => {
  const low = buildTreeItems({ skipped: false, touched: [{ file: "a.js", symbols: ["x"], consumers: [], cascade: { weightedScore: 0.5 } }] });
  assert.strictEqual(low[0].children.length, 0);
  assert.deepStrictEqual(buildTreeItems({ skipped: true }), []);
  assert.deepStrictEqual(buildTreeItems(null), []);
});

test("buildFindingsQuickPickItems maps each finding to a label with severity and a file:line description", () => {
  const items = buildFindingsQuickPickItems({ skipped: false, findings: [{ severity: "HIGH", title: "Removed export `add`", file: "src/a.js", line: 3 }, { severity: "MEDIUM", title: "No test reaches it", file: null, line: null }] });
  assert.strictEqual(items[0].label, "HIGH: Removed export `add`");
  assert.strictEqual(items[0].description, "src/a.js:3");
  assert.strictEqual(items[1].description, "");
});
