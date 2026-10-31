// The hand-off step (`fallout prompt` / `install-modes`) works with any AI coding agent, not only
// IBM Bob: generic by default, Bob-specific only when explicitly asked for.
import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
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

test("prompt defaults to a generic, agent-neutral hand-off (no Bob mention, saved as prompt.md)", () => {
  const repo = repoWithChange();
  try {
    const r = run(["prompt", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!/\bBob\b/.test(r.stdout));
    assert.match(r.stderr, /paste the prompt into your AI coding agent/);
    assert.ok(existsSync(path.join(repo, ".guardian", "prompt.md")));
  } finally { cleanup(repo); }
});

test("prompt --agent bob restores IBM Bob's exact wording and is saved as bob-prompt.md", () => {
  const repo = repoWithChange();
  try {
    const r = run(["prompt", "--repo", repo, "--agent", "bob"]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /Spawn three subagents in parallel/);
    assert.match(r.stderr, /now open .* in IBM Bob/);
    assert.ok(existsSync(path.join(repo, ".guardian", "bob-prompt.md")));
  } finally { cleanup(repo); }
});

test("an invalid --agent value is rejected by the parser", () => {
  const r = run(["prompt", "--agent", "copilot"]);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /choices/);
});

test("install-modes still defaults to Bob (backward compatible) when --target is not given", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-im-"));
  try {
    const r = run(["install-modes", "--project", dir]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /Installed 4 Bob modes/);
    assert.ok(existsSync(path.join(dir, ".bob", "custom_modes.yaml")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("install-modes --target agents-md writes AGENTS.md instead, and requires --project", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-am-"));
  try {
    const noProject = run(["install-modes", "--target", "agents-md"]);
    assert.strictEqual(noProject.status, 1);
    assert.match(noProject.stderr, /needs --project/);

    const r = run(["install-modes", "--target", "agents-md", "--project", dir]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /AGENTS\.md/);
    assert.match(r.stdout, /Claude Code, Cursor, Copilot/);
    const md = readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.match(md, /## fallout: blast-radius review/);
    assert.ok(!existsSync(path.join(dir, ".bob")), "agents-md target must not also create a .bob folder");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the top-level --help and install-modes --help no longer claim fallout is Bob-only", () => {
  const help = run(["--help"]).stdout;
  assert.ok(!/built for IBM Bob\)$/m.test(help.trim()));
  assert.match(help, /any AI\s*\ncoding agent|any AI coding agent/);
  const imHelp = run(["install-modes", "--help"]).stdout;
  assert.match(imHelp, /--target <target>/);
});
