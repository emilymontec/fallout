// modes.mjs: the agent-agnostic hand-off. No AI agent is named or special-cased anywhere here —
// buildAgentsMd/installAgentsMd write a plain AGENTS.md section, and buildPrompt always uses the
// same agent-neutral wording.
import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildAgentsMd, installAgentsMd, buildPrompt } from "../src/core/modes.mjs";

const withDir = (fn) => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-modes-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

const bareResult = (over = {}) => ({
  target: { label: "feature/x vs main", current: "feature/x" }, risk: "MEDIUM", verdict: "REVIEW",
  reasons: ["1 changed module(s) have no test that reaches them"], touched: [], stale: [],
  coverage: { uncoveredChanged: [{ file: "a.js" }] }, docsToRead: [], projectType: null, context: null, ...over,
});

test("buildAgentsMd is plain markdown and covers the four roles", () => {
  const md = buildAgentsMd("guardian.mjs");
  assert.match(md, /## fallout: blast-radius review/);
  assert.match(md, /Blast-radius analyst/);
  assert.match(md, /API & docs guardian/);
  assert.match(md, /Test synthesizer/);
  assert.ok(!/\bslug:|roleDefinition:/.test(md), "must not leak a tool-specific YAML schema into a plain markdown file");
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

test("installAgentsMd uses a relative cli path, portable after a clone on any OS", () => withDir((dir) => {
  const cli = path.join(dir, "..", "tool", "bin", "guardian.mjs");
  const res = installAgentsMd({ cli, project: dir });
  const content = readFileSync(res.file, "utf8");
  assert.ok(!content.includes(cli), "must not bake in an absolute path");
}));

test("buildPrompt uses agent-neutral wording: no agent named, fallout/ branch prefix", () => {
  const prompt = buildPrompt(bareResult(), "guardian.mjs");
  assert.ok(!/\bBob\b/i.test(prompt), "the prompt must not name any specific AI agent");
  assert.match(prompt, /fallout\/fix\/feature-x/);
});

test("buildPrompt mentions a detected project type and a high-cascade file", () => {
  const r = bareResult({ projectType: "library", context: { source: "heuristic", confidence: 0.6 }, touched: [{ file: "src/core.js", consumers: [], cascade: { weightedScore: 3 } }] });
  const prompt = buildPrompt(r, "guardian.mjs");
  assert.match(prompt, /Project type: library/);
  assert.match(prompt, /Cascading impact.*src\/core\.js.*weighted 3/);
});
