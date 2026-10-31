// Phase 10: a small, bounded local history of past analyses (.guardian/history.json) and the
// deterministic insights derived from it. No AI, no network — just counting what already happened.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export const HISTORY_FILE = "history.json";
export const MAX_ENTRIES = 200;

export const historyPath = (dir) => path.join(dir, HISTORY_FILE);

// Never throws: a missing or corrupt history file is treated as empty history, the same way a
// missing fallout.config.json is treated as "use the defaults" rather than an error.
export function loadHistory(dir) {
  const file = historyPath(dir);
  if (!existsSync(file)) return [];
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

// Compacts an analyze() result down to what's worth remembering across runs — not the full report
// (that's already in report.json for the current run; history is about trends over many runs).
export function toHistoryEntry(r) {
  if (r.skipped) return null;
  const cascading = r.touched.filter((t) => t.cascade?.weightedScore >= 2).map((t) => t.file);
  return {
    at: r.generatedAt,
    target: r.target.label,
    verdict: r.verdict,
    risk: r.risk,
    reasons: r.reasons,
    changedFiles: r.counts.changedFiles,
    touchedFiles: r.touched.map((t) => t.file),
    cascadingFiles: cascading,
    projectType: r.projectType,
  };
}

// Appends one entry and keeps only the most recent MAX_ENTRIES (oldest dropped first) — a rolling
// window, not an ever-growing log. Best-effort: a write failure here must never fail the analysis
// that triggered it, so callers should wrap this in try/catch (the CLI does).
export function recordEntry(dir, r) {
  const entry = toHistoryEntry(r);
  if (!entry) return null;
  const entries = [...loadHistory(dir), entry].slice(-MAX_ENTRIES);
  mkdirSync(dir, { recursive: true });
  writeFileSync(historyPath(dir), JSON.stringify(entries, null, 2));
  return entry;
}

export function clearHistory(dir) {
  if (existsSync(historyPath(dir))) writeFileSync(historyPath(dir), "[]");
}

// Reason strings carry per-change specifics (symbol names, counts), so they never repeat verbatim —
// but their *shape* does, because they all come from the same fixed set of templates in
// core/analyze.mjs. Classifying by shape is what turns raw text back into countable patterns.
// NOTE: keep this in sync with the reason strings `bump()` produces in core/analyze.mjs.
const REASON_CATEGORIES = [
  ["breaking-export", /removed export\(s\) are still used/],
  ["breaking-signature", /function signature changed and callers still use/],
  ["breaking-field", /removed model\/schema field is still referenced/],
  ["breaking-route", /documented API route\(s\) removed or changed/],
  ["stale-value", /still relied on by consumer code/],
  ["tests-failed", /test suite fails/],
  ["public-api-break", /breaking change\(s\) in files treated as public API/],
  ["core-file-change", /declared as core .*other modules depend/],
  ["cross-component", /other component\(s\) depend on what changed/],
  ["cascading-impact", /cascading impact beyond direct dependents/],
  ["stale-docs", /docs \/ specs \/ config still describe values/],
  ["undocumented-route", /new API route\(s\) missing from the OpenAPI spec/],
  ["undocumented-env", /environment variable\(s\) not documented/],
  ["uncovered", /changed module\(s\) have no test that reaches them/],
];
export function classifyReason(reason) {
  for (const [category, re] of REASON_CATEGORIES) if (re.test(reason)) return category;
  return "other";
}

// Deterministic pattern-mining over the last `window` entries: which reason shapes and which files
// keep coming back. No ML, no AI — just counting, the same spirit as the rest of core/.
export function computeInsights(allEntries, { window = 30 } = {}) {
  const entries = allEntries.slice(-window);
  if (!entries.length) return { total: 0, window: 0, verdicts: { OK: 0, REVIEW: 0, BLOCK: 0 }, topReasons: [], topFiles: [], currentStreak: null };

  const verdicts = { OK: 0, REVIEW: 0, BLOCK: 0 };
  for (const e of entries) verdicts[e.verdict] = (verdicts[e.verdict] ?? 0) + 1;

  const reasonCounts = new Map();
  for (const e of entries) for (const cat of uniqueCategories(e.reasons)) reasonCounts.set(cat, (reasonCounts.get(cat) ?? 0) + 1);
  const topReasons = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([category, count]) => ({ category, count, pct: Math.round((count / entries.length) * 100) }));

  const fileCounts = new Map();
  for (const e of entries) {
    const risky = new Set([...(e.verdict !== "OK" ? e.touchedFiles : []), ...e.cascadingFiles]);
    for (const f of risky) {
      const cur = fileCounts.get(f) ?? { file: f, count: 0, blocks: 0, reviews: 0 };
      cur.count++;
      if (e.verdict === "BLOCK") cur.blocks++;
      if (e.verdict === "REVIEW") cur.reviews++;
      fileCounts.set(f, cur);
    }
  }
  const topFiles = [...fileCounts.values()].sort((a, b) => b.count - a.count || b.blocks - a.blocks).slice(0, 8);

  let streakLen = 1;
  for (let i = entries.length - 1; i > 0 && entries[i].verdict === entries[i - 1].verdict; i--) streakLen++;
  const currentStreak = { verdict: entries[entries.length - 1].verdict, length: streakLen };

  return { total: allEntries.length, window: entries.length, verdicts, topReasons, topFiles, currentStreak };
}

function uniqueCategories(reasons) { return [...new Set(reasons.map(classifyReason))]; }
