// Phase 4: pre-commit hook and explicit branch comparison, against real temporary git repos.
import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup, signatureBreakRepo, uncoveredRepo } from "./helpers.mjs";
import { hookPath, HOOK_MARK } from "../src/core/hook.mjs";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "guardian.mjs");
const fallout = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
const gitCommit = (repo, env = {}) => spawnSync("git", ["-C", repo, "commit", "-q", "-m", "change"], { encoding: "utf8", env: { ...process.env, ...env } });

// a repo on main with pricing/checkout committed, then a signature change that is only staged
function stagedBreak() {
  const repo = makeRepo();
  write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.length;\n}\n");
  write(repo, "src/checkout.js", "import { calculateTotal } from './pricing.js';\nexport const t = (c) => calculateTotal(c.items);\n");
  write(repo, "tests/pricing.test.js", "import { calculateTotal } from '../src/pricing.js';\nconsole.assert(calculateTotal([]) === 0);\n");
  commit(repo, "initial");
  write(repo, "src/pricing.js", "export function calculateTotal(items, currency) {\n  return { n: items.length, currency };\n}\n");
  git(repo, ["add", "."]);
  return repo;
}

test("install-hook creates an executable hook with our marker and is idempotent", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const r = fallout("install-hook", "--repo", repo);
    assert.strictEqual(r.status, 0, r.stderr);
    const file = hookPath(repo);
    assert.ok(readFileSync(file, "utf8").includes(HOOK_MARK));
    if (process.platform !== "win32") assert.ok(statSync(file).mode & 0o100, "hook must be executable");
    assert.match(fallout("install-hook", "--repo", repo).stdout, /updated/);
  } finally { cleanup(repo); }
});

test("install-hook refuses to overwrite someone else's hook unless --force, and keeps a backup", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const file = hookPath(repo);
    writeFileSync(file, "#!/bin/sh\necho mine\n");
    const refused = fallout("install-hook", "--repo", repo);
    assert.strictEqual(refused.status, 1);
    assert.match(refused.stderr, /--force/);
    assert.strictEqual(readFileSync(file, "utf8"), "#!/bin/sh\necho mine\n");
    assert.strictEqual(fallout("install-hook", "--repo", repo, "--force").status, 0);
    assert.ok(readFileSync(file, "utf8").includes(HOOK_MARK));
    assert.strictEqual(readFileSync(path.join(path.dirname(file), "pre-commit.fallout-backup"), "utf8"), "#!/bin/sh\necho mine\n");
    assert.match(fallout("install-hook", "--repo", repo, "--uninstall").stdout, /restored your previous hook/);
    assert.strictEqual(readFileSync(file, "utf8"), "#!/bin/sh\necho mine\n");
  } finally { cleanup(repo); }
});

test("uninstall removes only our hook and respects core.hooksPath", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    git(repo, ["config", "core.hooksPath", ".githooks"]);
    fallout("install-hook", "--repo", repo);
    assert.ok(existsSync(path.join(repo, ".githooks", "pre-commit")));
    assert.match(fallout("install-hook", "--repo", repo, "--uninstall").stdout, /Removed/);
    assert.ok(!existsSync(path.join(repo, ".githooks", "pre-commit")));
    assert.match(fallout("install-hook", "--repo", repo, "--uninstall").stdout, /Nothing removed/);
  } finally { cleanup(repo); }
});

test("the hook really blocks a git commit whose verdict is BLOCK, and FALLOUT_SKIP lets it through", { skip: process.platform === "win32" }, () => {
  const repo = stagedBreak();
  try {
    assert.strictEqual(fallout("install-hook", "--repo", repo).status, 0);
    const blocked = gitCommit(repo);
    assert.notStrictEqual(blocked.status, 0, "commit should have been rejected");
    assert.match(blocked.stdout + blocked.stderr, /commit blocked/);
    assert.match(blocked.stdout + blocked.stderr, /src\/checkout\.js:/, "the evidence is printed (git sends hook stdout to stderr)");
    assert.strictEqual(git(repo, ["rev-list", "--count", "HEAD"]).trim(), "1");
    assert.strictEqual(gitCommit(repo, { FALLOUT_SKIP: "1" }).status, 0);
    assert.strictEqual(git(repo, ["rev-list", "--count", "HEAD"]).trim(), "2");
  } finally { cleanup(repo); }
});

test("the hook lets a harmless commit through silently", { skip: process.platform === "win32" }, () => {
  const repo = makeRepo();
  try {
    write(repo, "notes.md", "# a\n"); commit(repo, "init");
    fallout("install-hook", "--repo", repo);
    write(repo, "notes.md", "# b\n"); git(repo, ["add", "."]);
    const ok = gitCommit(repo);
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.ok(!/blocked/.test(ok.stdout + ok.stderr));
  } finally { cleanup(repo); }
});

test("a broken config does not trap the developer: the hook warns and allows the commit", { skip: process.platform === "win32" }, () => {
  const repo = stagedBreak();
  try {
    write(repo, "fallout.config.json", "{ nope");
    fallout("install-hook", "--repo", repo);
    git(repo, ["add", "."]);
    const r = gitCommit(repo);
    assert.strictEqual(r.status, 0);
    assert.match(r.stderr, /could not analyze/);
  } finally { cleanup(repo); }
});

test("--exit-code: 2 on BLOCK, 0 on REVIEW, and 0 without the flag", () => {
  const a = signatureBreakRepo(), b = uncoveredRepo();
  try {
    assert.strictEqual(fallout("analyze", "--repo", a, "--quiet", "--exit-code").status, 2);
    assert.strictEqual(fallout("analyze", "--repo", a, "--quiet").status, 0);
    assert.strictEqual(fallout("analyze", "--repo", b, "--quiet", "--exit-code").status, 0, "REVIEW does not fail");
    assert.strictEqual(fallout("analyze", "--repo", b, "--quiet", "--exit-code", "--blocking-risk", "medium").status, 2);
  } finally { cleanup(a); cleanup(b); }
});

test("--compare analyzes exactly the changes against that branch, and equals --base", () => {
  const repo = signatureBreakRepo();
  try {
    git(repo, ["checkout", "-q", "-b", "other"]);
    const viaCompare = JSON.parse(fallout("analyze", "--repo", repo, "--compare", "main", "--json", "--quiet").stdout);
    const viaBase = JSON.parse(fallout("analyze", "--repo", repo, "--base", "main", "--json", "--quiet").stdout);
    assert.strictEqual(viaCompare.target.label, "other vs main");
    assert.strictEqual(viaCompare.verdict, "BLOCK");
    assert.deepStrictEqual(viaCompare.reasons, viaBase.reasons);
    const both = fallout("analyze", "--repo", repo, "--compare", "main", "--base", "main");
    assert.strictEqual(both.status, 1);
    assert.match(both.stderr, /either --compare or --base/);
  } finally { cleanup(repo); }
});

test("--compare falls back to origin/<branch> (typical CI checkout) and explains a missing ref", () => {
  const repo = signatureBreakRepo();
  try {
    git(repo, ["update-ref", "refs/remotes/origin/release", "main"]);
    const r = JSON.parse(fallout("analyze", "--repo", repo, "--compare", "release", "--json", "--quiet").stdout);
    assert.strictEqual(r.target.label, "feature/moneda vs origin/release");
    assert.strictEqual(r.verdict, "BLOCK");
    const missing = fallout("analyze", "--repo", repo, "--compare", "nope");
    assert.strictEqual(missing.status, 1);
    assert.match(missing.stderr, /"nope" was not found.*fetch-depth: 0/);
  } finally { cleanup(repo); }
});
