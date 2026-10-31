import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { historyPath, loadHistory, toHistoryEntry, recordEntry, clearHistory, classifyReason, computeInsights, MAX_ENTRIES } from "../src/core/history.mjs";

const withDir = (fn) => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-hist-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

const okEntry = (over = {}) => ({ at: "2026-01-01T00:00:00.000Z", target: "x vs main", verdict: "OK", risk: "LOW", reasons: ["no downstream impact detected"], changedFiles: 1, touchedFiles: [], cascadingFiles: [], projectType: null, ...over });

test("loadHistory returns [] for a missing or corrupt file, never throws", () => withDir((dir) => {
  assert.deepStrictEqual(loadHistory(dir), []);
  writeFileSync(historyPath(dir), "{ not json");
  assert.deepStrictEqual(loadHistory(dir), []);
  writeFileSync(historyPath(dir), JSON.stringify({ not: "an array" }));
  assert.deepStrictEqual(loadHistory(dir), []);
}));

test("toHistoryEntry returns null for a skipped result, and a compact summary otherwise", () => {
  assert.strictEqual(toHistoryEntry({ skipped: true }), null);
  const r = {
    skipped: false, generatedAt: "2026-02-01T00:00:00.000Z", target: { label: "feature vs main" },
    verdict: "BLOCK", risk: "HIGH", reasons: ["r1"], counts: { changedFiles: 2 }, projectType: "library",
    touched: [{ file: "src/a.js", cascade: { weightedScore: 2.5 } }, { file: "src/b.js", cascade: { weightedScore: 0 } }],
  };
  const e = toHistoryEntry(r);
  assert.strictEqual(e.verdict, "BLOCK");
  assert.deepStrictEqual(e.touchedFiles, ["src/a.js", "src/b.js"]);
  assert.deepStrictEqual(e.cascadingFiles, ["src/a.js"]);
  assert.strictEqual(e.projectType, "library");
});

test("recordEntry appends to the file and caps at MAX_ENTRIES (oldest dropped first)", () => withDir((dir) => {
  recordEntry(dir, { skipped: false, generatedAt: "t1", target: { label: "x" }, verdict: "OK", risk: "LOW", reasons: [], counts: { changedFiles: 1 }, touched: [], projectType: null });
  recordEntry(dir, { skipped: false, generatedAt: "t2", target: { label: "x" }, verdict: "REVIEW", risk: "MEDIUM", reasons: [], counts: { changedFiles: 1 }, touched: [], projectType: null });
  const h = loadHistory(dir);
  assert.strictEqual(h.length, 2);
  assert.strictEqual(h[1].verdict, "REVIEW");

  for (let i = 0; i < MAX_ENTRIES + 5; i++) recordEntry(dir, { skipped: false, generatedAt: `t${i}`, target: { label: "x" }, verdict: "OK", risk: "LOW", reasons: [], counts: { changedFiles: 1 }, touched: [], projectType: null });
  const capped = loadHistory(dir);
  assert.strictEqual(capped.length, MAX_ENTRIES);
  assert.strictEqual(capped[capped.length - 1].at, `t${MAX_ENTRIES + 4}`);
}));

test("recordEntry on a skipped result records nothing and returns null", () => withDir((dir) => {
  const result = recordEntry(dir, { skipped: true });
  assert.strictEqual(result, null);
  assert.strictEqual(existsSync(historyPath(dir)), false);
}));

test("clearHistory empties the file without deleting it", () => withDir((dir) => {
  recordEntry(dir, { skipped: false, generatedAt: "t1", target: { label: "x" }, verdict: "OK", risk: "LOW", reasons: [], counts: { changedFiles: 1 }, touched: [], projectType: null });
  clearHistory(dir);
  assert.deepStrictEqual(loadHistory(dir), []);
  assert.ok(existsSync(historyPath(dir)));
  clearHistory(dir); // idempotent on an already-empty / nonexistent file
}));

test("classifyReason maps known reason templates to stable categories, and falls back to 'other'", () => {
  assert.strictEqual(classifyReason("3 removed export(s) are still used by consumers"), "breaking-export");
  assert.strictEqual(classifyReason("function signature changed and callers still use the old one"), "breaking-signature");
  assert.strictEqual(classifyReason("2 changed module(s) have no test that reaches them"), "uncovered");
  assert.strictEqual(classifyReason("cascading impact beyond direct dependents: `x.js` (weighted score 3)"), "cascading-impact");
  assert.strictEqual(classifyReason("something fallout has never said before"), "other");
});

test("computeInsights on empty history returns a clean zero-state, not a crash", () => {
  const i = computeInsights([]);
  assert.strictEqual(i.total, 0);
  assert.deepStrictEqual(i.verdicts, { OK: 0, REVIEW: 0, BLOCK: 0 });
  assert.strictEqual(i.currentStreak, null);
});

test("computeInsights counts verdicts, recurring reason categories and risky files within the window", () => {
  const entries = [
    okEntry({ verdict: "BLOCK", reasons: ["2 removed export(s) are still used by consumers"], touchedFiles: ["src/pricing.js"] }),
    okEntry({ verdict: "BLOCK", reasons: ["2 removed export(s) are still used by consumers"], touchedFiles: ["src/pricing.js"] }),
    okEntry({ verdict: "REVIEW", reasons: ["1 changed module(s) have no test that reaches them"], touchedFiles: ["src/pricing.js"] }),
    okEntry({ verdict: "OK" }),
  ];
  const i = computeInsights(entries);
  assert.deepStrictEqual(i.verdicts, { OK: 1, REVIEW: 1, BLOCK: 2 });
  assert.strictEqual(i.topReasons[0].category, "breaking-export");
  assert.strictEqual(i.topReasons[0].count, 2);
  assert.strictEqual(i.topFiles[0].file, "src/pricing.js");
  assert.strictEqual(i.topFiles[0].count, 3);
  assert.strictEqual(i.topFiles[0].blocks, 2);
  assert.strictEqual(i.currentStreak.verdict, "OK");
  assert.strictEqual(i.currentStreak.length, 1);
});

test("computeInsights only looks at the last `window` entries, and reports total vs window separately", () => {
  const entries = [...Array(10)].map(() => okEntry({ verdict: "BLOCK" })).concat([...Array(5)].map(() => okEntry({ verdict: "OK" })));
  const i = computeInsights(entries, { window: 5 });
  assert.strictEqual(i.total, 15);
  assert.strictEqual(i.window, 5);
  assert.deepStrictEqual(i.verdicts, { OK: 5, REVIEW: 0, BLOCK: 0 });
});

test("currentStreak counts consecutive identical verdicts at the end of the window", () => {
  const entries = [okEntry({ verdict: "BLOCK" }), okEntry({ verdict: "OK" }), okEntry({ verdict: "OK" }), okEntry({ verdict: "OK" })];
  assert.deepStrictEqual(computeInsights(entries).currentStreak, { verdict: "OK", length: 3 });
});

test("a file only counts as risky for OK entries when it also has a high cascade score", () => {
  const entries = [okEntry({ verdict: "OK", touchedFiles: ["src/a.js"], cascadingFiles: [] }), okEntry({ verdict: "OK", touchedFiles: ["src/b.js"], cascadingFiles: ["src/b.js"] })];
  const i = computeInsights(entries);
  assert.ok(!i.topFiles.some((f) => f.file === "src/a.js"));
  assert.ok(i.topFiles.some((f) => f.file === "src/b.js"));
});
