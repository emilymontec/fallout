// Phases 8/9 wired into the real CLI: `fallout generate-tests` and `fallout verify-fix`.
import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "guardian.mjs");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

function discountRepo() {
  const repo = makeRepo();
  write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/discount"]);
  write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\nexport function applyDiscount(total, pct) {\n  return total * (1 - pct / 100);\n}\n");
  commit(repo, "add applyDiscount");
  return repo;
}

test("generate-tests without --with-ai writes a ready-to-paste prompt and names the detected framework", () => {
  const repo = discountRepo();
  try {
    const r = run(["generate-tests", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /Framework detected: node:test/);
    assert.match(r.stdout, /prompt only/);
    const dir = path.join(repo, ".guardian", "suggested-tests");
    const f = readdirSync(dir).find((f) => f.endsWith(".prompt.md"));
    assert.ok(f);
    const prompt = readFileSync(path.join(dir, f), "utf8");
    assert.match(prompt, /applyDiscount/);
  } finally { cleanup(repo); }
});

test("generate-tests --with-ai --ai-provider none still works (no provider => prompts, not code)", () => {
  const repo = discountRepo();
  try {
    const r = run(["generate-tests", "--repo", repo, "--with-ai", "--ai-provider", "none"]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /prompt only/);
  } finally { cleanup(repo); }
});

test("generate-tests says there is nothing to propose when every change is already covered", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/a.js", "export function f() { return 1; }\n");
    write(repo, "tests/a.test.js", "import test from 'node:test';\nimport assert from 'node:assert';\nimport { f } from '../src/a.js';\ntest('f', () => { assert.strictEqual(f(), 1); });\n");
    commit(repo, "init");
    git(repo, ["checkout", "-q", "-b", "x"]);
    write(repo, "src/a.js", "export function f() { return 2; }\n");
    commit(repo, "tweak");
    const r = run(["generate-tests", "--repo", repo]);
    assert.strictEqual(r.status, 0);
    assert.match(r.stdout, /nothing to propose/);
  } finally { cleanup(repo); }
});

test("generate-tests --limit caps how many files get a prompt/generation", () => {
  const repo = makeRepo();
  try {
    for (const n of [1, 2, 3]) write(repo, `src/m${n}.js`, `export function f${n}() { return ${n}; }\n`);
    commit(repo, "init");
    git(repo, ["checkout", "-q", "-b", "x"]);
    for (const n of [1, 2, 3]) write(repo, `src/m${n}.js`, `export function f${n}() { return ${n}; }\nexport function g${n}() { return ${n}+1; }\n`);
    commit(repo, "tweak all");
    const r = run(["generate-tests", "--repo", repo, "--limit", "1"]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /skipped, over --limit 1/);
    const dir = path.join(repo, ".guardian", "suggested-tests");
    assert.strictEqual(readdirSync(dir).filter((f) => f.endsWith(".prompt.md")).length, 1);
  } finally { cleanup(repo); }
});

test("verify-fix: a harmless patch is VERIFIED (exit 0), a breaking one is NOT VERIFIED (exit 1)", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\n");
    commit(repo, "initial");
    const before = readFileSync(path.join(repo, "src/pricing.js"), "utf8");

    write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0) * 1.1;\n}\n");
    const goodPatch = git(repo, ["diff", "--", "src/pricing.js"]);
    git(repo, ["checkout", "--", "src/pricing.js"]);
    const goodFile = path.join(repo, "good.patch");
    writeFileSync(goodFile, goodPatch);
    const ok = run(["verify-fix", "--repo", repo, "--patch", goodFile, "--skip-tests"]);
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /✓ VERIFIED/);

    write(repo, "src/checkout.js", "import { calculateTotal } from './pricing.js';\nexport const t = (c) => calculateTotal(c.items);\n");
    commit(repo, "add a caller");
    writeFileSync(path.join(repo, "src/pricing.js"), before);
    write(repo, "src/pricing.js", "export function calculateTotal(items, currency) {\n  return { amount: items.reduce((s, i) => s + i.price * i.qty, 0), currency };\n}\n");
    const badPatch = git(repo, ["diff", "--", "src/pricing.js"]);
    git(repo, ["checkout", "--", "src/pricing.js"]);
    const badFile = path.join(repo, "bad.patch");
    writeFileSync(badFile, badPatch);
    const bad = run(["verify-fix", "--repo", repo, "--patch", badFile, "--skip-tests"]);
    assert.strictEqual(bad.status, 1);
    assert.match(bad.stdout, /✗ NOT VERIFIED/);
    assert.match(bad.stdout, /BLOCK/);

    const dirty = git(repo, ["status", "--porcelain"]).trim().split("\n").filter((l) => l && !/\.patch$/.test(l.trim()));
    assert.deepStrictEqual(dirty, [], "the real checkout's tracked files must stay clean (only our own untracked *.patch files may show up)");
  } finally { cleanup(repo); }
});

test("verify-fix --output json prints the structured result", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    write(repo, "a.txt", "y");
    const patch = git(repo, ["diff", "--", "a.txt"]);
    git(repo, ["checkout", "--", "a.txt"]);
    const file = path.join(repo, "x.patch");
    writeFileSync(file, patch);
    const r = run(["verify-fix", "--repo", repo, "--patch", file, "--skip-tests", "--output", "json"]);
    const out = JSON.parse(r.stdout);
    assert.strictEqual(out.ok, true);
    assert.strictEqual(out.tests.ran, false);
  } finally { cleanup(repo); }
});

test("verify-fix --keep leaves the worktree path in the output, and --patch is required", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    write(repo, "a.txt", "y");
    const patch = git(repo, ["diff", "--", "a.txt"]);
    git(repo, ["checkout", "--", "a.txt"]);
    const file = path.join(repo, "x.patch");
    writeFileSync(file, patch);
    const r = run(["verify-fix", "--repo", repo, "--patch", file, "--skip-tests", "--keep"]);
    assert.match(r.stdout, /Worktree kept at:/);
    const wt = r.stdout.match(/Worktree kept at: (\S+)/)[1];
    assert.ok(existsSync(wt));
    git(repo, ["worktree", "remove", wt, "--force"]);

    const missing = run(["verify-fix", "--repo", repo]);
    assert.notStrictEqual(missing.status, 0);
    assert.match(missing.stderr, /required option/);
  } finally { cleanup(repo); }
});

test("verify-fix reports a clean VerifyError (not a stack trace) for a bad patch file", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const bad = path.join(repo, "bad.patch");
    writeFileSync(bad, "not a patch at all\n");
    const r = run(["verify-fix", "--repo", repo, "--patch", bad, "--skip-tests"]);
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /\[fallout\]/);
    assert.ok(!/at VerifyError|at Object/.test(r.stderr), "should not leak a JS stack trace to the user");
  } finally { cleanup(repo); }
});
