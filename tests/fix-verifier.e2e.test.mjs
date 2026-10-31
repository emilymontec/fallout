// Phase 9: verifyFix applies a patch in an isolated worktree, runs tests, re-analyzes, and always
// leaves the developer's own checkout untouched.
import test from "node:test";
import assert from "node:assert";
import { writeFileSync, mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { verifyFix, VerifyError } from "../src/agents/fix-verifier.mjs";
import { installHook } from "../src/core/hook.mjs";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

function writePatch(text) {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-patch-"));
  const file = path.join(dir, "fix.patch");
  writeFileSync(file, text);
  return file;
}

// Builds a syntactically correct unified diff by actually editing the file and asking git for it
// (hand-written patch text is easy to get subtly wrong — wrong hunk line counts, etc).
function realPatch(repo, file, newContent) {
  const before = readFileSync(path.join(repo, file), "utf8");
  write(repo, file, newContent);
  const diff = git(repo, ["diff", "--", file]);
  git(repo, ["checkout", "--", file]);
  writeFileSync(path.join(repo, file), before);
  return diff;
}

function pricingRepo() {
  const repo = makeRepo();
  write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\n");
  write(repo, "src/checkout.js", "import { calculateTotal } from './pricing.js';\nexport function checkout(cart) {\n  return calculateTotal(cart.items);\n}\n");
  commit(repo, "initial");
  return repo;
}

const GOOD_SRC = "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0) * 1.1;\n}\n";
const BAD_SRC = "export function calculateTotal(items, currency) {\n  return { amount: items.reduce((s, i) => s + i.price * i.qty, 0), currency };\n}\n";

test("a harmless patch verifies ok, re-analyzed and cleaned up, and the original checkout is untouched", async () => {
  const repo = pricingRepo();
  const headBefore = git(repo, ["rev-parse", "HEAD"]).trim();
  try {
    const r = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", GOOD_SRC)), runTests: false });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.analysis.verdict, "REVIEW"); // no test reaches pricing.js, but no breaking usage
    assert.strictEqual(git(repo, ["rev-parse", "HEAD"]).trim(), headBefore, "the developer's branch must not move");
    assert.strictEqual(git(repo, ["status", "--porcelain"]).trim(), "", "the working tree must be clean");
    assert.deepStrictEqual(git(repo, ["worktree", "list", "--porcelain"]).trim().split("\n\n").length, 1, "no leftover worktree");
  } finally { cleanup(repo); }
});

test("a patch that reintroduces a breaking change comes back ok:false with the BLOCK evidence", async () => {
  const repo = pricingRepo();
  try {
    const r = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", BAD_SRC)), runTests: false });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.analysis.verdict, "BLOCK");
    assert.ok(r.analysis.reasons.some((x) => /signature changed/.test(x)));
  } finally { cleanup(repo); }
});

test("a patch that fails the project's own tests comes back ok:false even when the static analysis is clean", async () => {
  const repo = pricingRepo();
  try {
    write(repo, "package.json", JSON.stringify({ scripts: { test: "node --test" } }));
    write(repo, "tests/pricing.test.js", "import test from 'node:test';\nimport assert from 'node:assert';\nimport { calculateTotal } from '../src/pricing.js';\ntest('x', () => { assert.strictEqual(calculateTotal([{price:2,qty:3}]), 6); });\n");
    commit(repo, "add tests");
    const r = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", GOOD_SRC)) });
    assert.strictEqual(r.tests.ran, true);
    assert.strictEqual(r.tests.passed, false);
    assert.strictEqual(r.ok, false, "static analysis alone is not enough; a broken test suite must fail verification");
    assert.strictEqual(r.analysis.verdict, "OK", "the static analysis genuinely sees nothing wrong here");
  } finally { cleanup(repo); }
});

test("a patch that applies cleanly and passes tests comes back ok:true", async () => {
  const repo = pricingRepo();
  try {
    write(repo, "package.json", JSON.stringify({ scripts: { test: "node --test" } }));
    write(repo, "tests/pricing.test.js", "import test from 'node:test';\nimport assert from 'node:assert';\nimport { calculateTotal } from '../src/pricing.js';\ntest('x', () => { assert.ok(calculateTotal([{price:2,qty:3}]) > 0); });\n");
    commit(repo, "add tests");
    const r = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", GOOD_SRC)) });
    assert.strictEqual(r.tests.passed, true);
    assert.strictEqual(r.ok, true);
  } finally { cleanup(repo); }
});

test("an unparseable patch rejects with VerifyError('patch-failed') and still leaves no worktree behind", async () => {
  const repo = pricingRepo();
  try {
    await assert.rejects(verifyFix({ repoInput: repo, patchFile: writePatch("not a real patch\n"), runTests: false }), (e) => e instanceof VerifyError && e.code === "patch-failed");
    assert.strictEqual(git(repo, ["worktree", "list", "--porcelain"]).trim().split("\n\n").length, 1);
  } finally { cleanup(repo); }
});

test("a missing patch file rejects clearly without touching git at all", async () => {
  const repo = pricingRepo();
  try {
    await assert.rejects(verifyFix({ repoInput: repo, patchFile: "/no/such/file.patch" }), (e) => e instanceof VerifyError && e.code === "no-patch");
  } finally { cleanup(repo); }
});

test("a no-op diff (identical content) never reports ok:true: it is rejected before any analysis runs", async () => {
  const repo = pricingRepo();
  try {
    const current = readFileSync(path.join(repo, "src/pricing.js"), "utf8");
    const noop = realPatch(repo, "src/pricing.js", current); // editing to the exact same content -> an empty diff
    assert.strictEqual(noop, "", "sanity check: this really produced an empty diff");
    // git itself refuses to apply a zero-byte patch file, which is exactly the outcome we want:
    // nothing gets silently treated as a verified fix.
    await assert.rejects(verifyFix({ repoInput: repo, patchFile: writePatch(noop), runTests: false }), (e) => e instanceof VerifyError && e.code === "patch-failed");
  } finally { cleanup(repo); }
});

test("--keep (keep: true) leaves the worktree on disk for inspection instead of removing it", async () => {
  const repo = pricingRepo();
  try {
    const r = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", GOOD_SRC)), runTests: false, keep: true });
    assert.ok(r.worktree && existsSync(r.worktree));
    assert.ok(existsSync(path.join(r.worktree, "src", "pricing.js")));
    git(repo, ["worktree", "remove", r.worktree, "--force"]);
  } finally { cleanup(repo); }
});

test("verifyFix works correctly even when the repo also has `fallout install-hook` installed (worktrees share .git/hooks)", { skip: process.platform === "win32" }, async () => {
  const repo = pricingRepo();
  try {
    installHook(repo, { cli: "/dev/null" }); // content doesn't matter here, only that a hook exists
    const good = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", GOOD_SRC)), runTests: false });
    assert.strictEqual(good.ok, true, "the hook must not interfere with verify-fix's own internal commit");
    const bad = await verifyFix({ repoInput: repo, patchFile: writePatch(realPatch(repo, "src/pricing.js", BAD_SRC)), runTests: false });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.analysis.verdict, "BLOCK", "the BLOCK must come from verify-fix's own re-analysis, not from the hook rejecting its internal commit");
  } finally { cleanup(repo); }
});

test("base lets the re-analysis compare against something other than the pre-patch commit (default: the pre-patch HEAD)", async () => {
  const repo = pricingRepo();
  try {
    git(repo, ["branch", "release"]); // still points at the same commit as HEAD right now
    const patch = realPatch(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0) * 1.1;\n}\n");
    const withDefault = await verifyFix({ repoInput: repo, patchFile: writePatch(patch), runTests: false });
    const withExplicit = await verifyFix({ repoInput: repo, patchFile: writePatch(patch), base: "release", runTests: false });
    assert.strictEqual(withExplicit.base, "release");
    assert.deepStrictEqual(withExplicit.analysis.reasons, withDefault.analysis.reasons, "release and the default base are the same commit here, so the re-analysis agrees");
  } finally { cleanup(repo); }
});
