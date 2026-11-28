// The hand-off step (`fallout prompt` / `install-modes`) is agent-agnostic: it works with any AI
// coding agent and never names or special-cases a specific one.
import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "guardian.mjs");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

function repoWithChange() {
  const repo = makeRepo();
  write(repo, "src/a.js", "export function f() { return 1; }\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/x"]);
  write(repo, "src/a.js", "export function f() { return 2; }\n");
  commit(repo, "tweak");
  return repo;
}

test("prompt is agent-neutral: no AI agent named, saved as prompt.md", () => {
  const repo = repoWithChange();
  try {
    const r = run(["prompt", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!/\bBob\b/i.test(r.stdout));
    assert.match(r.stderr, /paste the prompt into your AI coding agent/);
    assert.ok(existsSync(path.join(repo, ".guardian", "prompt.md")));
  } finally { cleanup(repo); }
});

test("prompt does not accept an --agent flag (there is only one, universal, wording)", () => {
  const r = run(["prompt", "--agent", "something"]);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /unknown option/i);
});

test("install-modes writes a generic AGENTS.md section, never a tool-specific folder", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-im-"));
  try {
    const r = run(["install-modes", "--project", dir]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /AGENTS\.md/);
    assert.match(r.stdout, /Claude Code, Cursor, Copilot/);
    const md = readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.match(md, /## fallout: blast-radius review/);
    assert.ok(!existsSync(path.join(dir, ".bob")), "must never create a .bob folder or any other agent-specific folder");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("install-modes --project defaults to the current directory", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-im-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "install-modes"], { encoding: "utf8", cwd: dir });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(existsSync(path.join(dir, "AGENTS.md")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("install-modes does not accept a --target flag (there is only one, universal, output)", () => {
  const r = run(["install-modes", "--target", "something"]);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /unknown option/i);
});

test("the top-level --help and install-modes --help never name a specific AI agent", () => {
  const help = run(["--help"]).stdout;
  assert.ok(!/\bBob\b|\bIBM\b/i.test(help));
  assert.match(help, /any AI coding agent/);
  const imHelp = run(["install-modes", "--help"]).stdout;
  assert.ok(!/\bBob\b|\bIBM\b/i.test(imHelp));
});
