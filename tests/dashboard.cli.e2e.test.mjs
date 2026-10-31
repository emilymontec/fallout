import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "guardian.mjs");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

test("dashboard works with no history yet (clear empty state, still a valid page)", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const r = run(["dashboard", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /no history yet/);
    const html = readFileSync(path.join(repo, ".guardian", "dashboard.html"), "utf8");
    assert.match(html, /No history recorded yet/);
  } finally { cleanup(repo); }
});

test("dashboard reflects real recorded runs: verdict dots and a repeat-offender file", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/a.js", "export function f() { return 0; }\n");
    commit(repo, "initial");
    for (let i = 1; i <= 2; i++) {
      git(repo, ["checkout", "-q", "-b", `feature/${i}`]);
      write(repo, "src/a.js", `export function f() { return ${i}; }\n`);
      commit(repo, `tweak ${i}`);
      run(["analyze", "--repo", repo, "--quiet"]);
      git(repo, ["checkout", "-q", "main"]);
    }
    const r = run(["dashboard", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /Dashboard written:/);
    const file = path.join(repo, ".guardian", "dashboard.html");
    assert.ok(existsSync(file));
    const html = readFileSync(file, "utf8");
    assert.match(html, /<!doctype html>/);
    assert.match(html, /src\/a\.js/);
    assert.match(html, /class="dot med"/); // REVIEW: no test reaches src/a.js
  } finally { cleanup(repo); }
});

test("--open prints a file:// URL in addition to writing the file", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const r = run(["dashboard", "--repo", repo, "--open"]);
    assert.match(r.stdout, /file:\/\//);
  } finally { cleanup(repo); }
});
