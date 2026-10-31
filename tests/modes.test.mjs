// modes.mjs had no dedicated tests before (bin/guardian.mjs only checked the commands existed in
// --help). Covers both hand-off paths: Bob's own custom_modes.yaml and the agent-agnostic AGENTS.md.
import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { buildModes, installModes, buildAgentsMd, installAgentsMd, buildPrompt } from "../src/core/modes.mjs";

const withDir = (fn) => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-modes-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

const bareResult = (over = {}) => ({
  target: { label: "feature/x vs main", current: "feature/x" }, risk: "MEDIUM", verdict: "REVIEW",
  reasons: ["1 changed module(s) have no test that reaches them"], touched: [], stale: [],
  coverage: { uncoveredChanged: [{ file: "a.js" }] }, docsToRead: [], projectType: null, context: null, ...over,
});

test("buildModes defines the four Bob roles with the documented write permissions", () => {
  const modes = buildModes("/path/to/guardian.mjs");
  assert.deepStrictEqual(modes.map((m) => m.slug), ["pr-guardian", "blast-radius-analyst", "api-docs-guardian", "test-synthesizer"]);
  const readOnly = modes.find((m) => m.slug === "blast-radius-analyst");
  assert.ok(!readOnly.groups.some((g) => Array.isArray(g) && g[0] === "edit"), "the analyst must never be able to edit files");
  const docs = modes.find((m) => m.slug === "api-docs-guardian");
  assert.ok(docs.groups.some((g) => Array.isArray(g) && g[0] === "edit"));
  const tests = modes.find((m) => m.slug === "test-synthesizer");
  assert.ok(tests.groups.some((g) => Array.isArray(g) && g[0] === "edit"));
});

test("installModes creates a fresh custom_modes.yaml when none exists, and it's valid YAML", () => withDir((dir) => {
  const res = installModes({ cli: "/x/guardian.mjs", project: dir });
  assert.strictEqual(res.backup, null);
  assert.strictEqual(res.file, path.join(dir, ".bob", "custom_modes.yaml"));
  const parsed = parse(readFileSync(res.file, "utf8"));
  assert.strictEqual(parsed.customModes.length, 4);
}));

test("installModes merges into an existing file, replacing only fallout's own modes and keeping the user's", () => withDir((dir) => {
  const file = path.join(dir, ".bob", "custom_modes.yaml");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "customModes:\n  - slug: my-own-mode\n    name: Mine\n");
  const first = installModes({ cli: "/x/guardian.mjs", project: dir });
  assert.strictEqual(first.replaced.length, 0);
  const parsedOnce = parse(readFileSync(file, "utf8"));
  assert.strictEqual(parsedOnce.customModes.length, 5);
  assert.ok(parsedOnce.customModes.some((m) => m.slug === "my-own-mode"));

  const second = installModes({ cli: "/x/guardian.mjs", project: dir });
  assert.strictEqual(second.replaced.length, 4, "re-running must update fallout's own modes, not duplicate them");
  assert.ok(existsSync(second.backup));
  const parsedTwice = parse(readFileSync(file, "utf8"));
  assert.strictEqual(parsedTwice.customModes.length, 5, "still just the 4 fallout modes + the user's own, no duplicates");
}));

test("installModes uses a relative cli path for a project install, and an absolute one for a global install", () => withDir((dir) => {
  const cli = path.join(dir, "..", "tool", "bin", "guardian.mjs");
  const res = installModes({ cli, project: dir });
  const content = readFileSync(res.file, "utf8");
  assert.ok(!content.includes(cli), "a project install must not bake in an absolute path");
  const global = installModes({ cli, project: null });
  assert.strictEqual(global.file, path.join(homedir(), ".bob", "settings", "custom_modes.yaml"));
}));

test("buildAgentsMd is plain markdown (no Bob-specific schema) and covers the same four roles", () => {
  const md = buildAgentsMd("guardian.mjs");
  assert.match(md, /## fallout: blast-radius review/);
  assert.match(md, /Blast-radius analyst/);
  assert.match(md, /API & docs guardian/);
  assert.match(md, /Test synthesizer/);
  assert.ok(!/\bslug:|roleDefinition:/.test(md), "must not leak Bob's YAML schema into a plain markdown file");
});

test("installAgentsMd creates AGENTS.md when missing", () => withDir((dir) => {
  const res = installAgentsMd({ cli: "/x/guardian.mjs", project: dir });
  assert.strictEqual(res.backup, null);
  assert.strictEqual(res.updated, false);
  assert.match(readFileSync(path.join(dir, "AGENTS.md"), "utf8"), /## fallout: blast-radius review/);
}));

test("installAgentsMd preserves the rest of an existing AGENTS.md and only touches fallout's own section", () => withDir((dir) => {
  const file = path.join(dir, "AGENTS.md");
  writeFileSync(file, "# My project\n\nAlways run `npm test` first.\n");
  const first = installAgentsMd({ cli: "/x/guardian.mjs", project: dir });
  assert.strictEqual(first.updated, false);
  let content = readFileSync(file, "utf8");
  assert.match(content, /Always run `npm test` first\./);
  assert.match(content, /## fallout: blast-radius review/);

  const second = installAgentsMd({ cli: "/x/guardian.mjs", project: dir });
  assert.strictEqual(second.updated, true);
  assert.ok(existsSync(second.backup));
  content = readFileSync(file, "utf8");
  assert.strictEqual((content.match(/## fallout: blast-radius review/g) || []).length, 1, "must not duplicate the section on a second run");
  assert.match(content, /Always run `npm test` first\./, "the user's own content must survive an update");
}));

test("buildPrompt defaults to agent-neutral wording: no literal Bob mentions, fallout/ branch prefix", () => {
  const prompt = buildPrompt(bareResult(), "guardian.mjs");
  assert.ok(!/\bBob\b/.test(prompt), "the default prompt must not mention Bob at all");
  assert.match(prompt, /fallout\/fix\/feature-x/);
  assert.ok(!/subagents-analyst|bob\/guardian-fix/.test(prompt));
});

test('buildPrompt(..., { agent: "bob" }) restores the exact Bob-specific wording and branch', () => {
  const prompt = buildPrompt(bareResult(), "guardian.mjs", { agent: "bob" });
  assert.match(prompt, /Spawn three subagents in parallel/);
  assert.match(prompt, /blast-radius-analyst, api-docs-guardian, test-synthesizer/);
  assert.match(prompt, /bob\/guardian-fix\/feature-x/);
  assert.match(prompt, /this version of Bob/);
});

test("buildPrompt mentions a detected project type and a high-cascade file regardless of agent", () => {
  const r = bareResult({ projectType: "library", context: { source: "heuristic", confidence: 0.6 }, touched: [{ file: "src/core.js", consumers: [], cascade: { weightedScore: 3 } }] });
  const prompt = buildPrompt(r, "guardian.mjs");
  assert.match(prompt, /Project type: library/);
  assert.match(prompt, /Cascading impact.*src\/core\.js.*weighted 3/);
});
