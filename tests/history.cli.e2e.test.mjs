// Phase 10 wired into the real CLI: analyze records history automatically, `fallout history` reads it.
import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "guardian.mjs");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

function repoWithOneChange(n = 1) {
  const repo = makeRepo();
  write(repo, "src/a.js", "export function f() { return 0; }\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", `feature/${n}`]);
  write(repo, "src/a.js", `export function f() { return ${n}; }\n`);
  commit(repo, `tweak ${n}`);
  return repo;
}

test("analyze records a history entry by default, and --no-history skips it", () => {
  const repo = repoWithOneChange();
  try {
    assert.strictEqual(run(["analyze", "--repo", repo, "--quiet"]).status, 0);
    const file = path.join(repo, ".guardian", "history.json");
    assert.ok(existsSync(file));
    assert.strictEqual(JSON.parse(readFileSync(file, "utf8")).length, 1);

    git(repo, ["checkout", "-q", "main"]);
    git(repo, ["checkout", "-q", "-b", "feature/2"]);
    write(repo, "src/a.js", "export function f() { return 2; }\n");
    commit(repo, "tweak 2");
    run(["analyze", "--repo", repo, "--quiet", "--no-history"]);
    assert.strictEqual(JSON.parse(readFileSync(file, "utf8")).length, 1, "--no-history must not add an entry");
  } finally { cleanup(repo); }
});

test("a skipped analysis (nothing to compare) never writes a history entry", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const r = run(["analyze", "--repo", repo, "--quiet"]);
    assert.strictEqual(r.status, 0);
    assert.ok(!existsSync(path.join(repo, ".guardian", "history.json")));
  } finally { cleanup(repo); }
});

test("`fallout history` summarizes recorded runs: verdicts, streak, top reasons and repeat files", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/a.js", "export function f() { return 0; }\n");
    commit(repo, "initial");
    for (let i = 1; i <= 3; i++) {
      git(repo, ["checkout", "-q", "-b", `feature/${i}`]);
      write(repo, "src/a.js", `export function f() { return ${i}; }\n`);
      commit(repo, `tweak ${i}`);
      assert.strictEqual(run(["analyze", "--repo", repo, "--quiet"]).status, 0);
      git(repo, ["checkout", "-q", "main"]);
    }
    const r = run(["history", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /3 run\(s\) recorded/);
    assert.match(r.stdout, /REVIEW 3/);
    assert.match(r.stdout, /Current streak: 3x REVIEW/);
    assert.match(r.stdout, /uncovered: 3\/3 \(100%\)/);
    assert.match(r.stdout, /src\/a\.js: flagged 3x/);
  } finally { cleanup(repo); }
});

test("`fallout history --output json` returns the raw entries and insights together", () => {
  const repo = repoWithOneChange();
  try {
    run(["analyze", "--repo", repo, "--quiet"]);
    const r = run(["history", "--repo", repo, "--output", "json"]);
    const out = JSON.parse(r.stdout);
    assert.strictEqual(out.entries.length, 1);
    assert.strictEqual(out.insights.total, 1);
  } finally { cleanup(repo); }
});

test("`fallout history` on an empty project says so instead of crashing", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x"); commit(repo, "init");
    const r = run(["history", "--repo", repo]);
    assert.strictEqual(r.status, 0);
    assert.match(r.stdout, /No history yet/);
  } finally { cleanup(repo); }
});

test("`fallout history --clear` empties the file and a later analyze starts counting from zero again", () => {
  const repo = repoWithOneChange();
  try {
    run(["analyze", "--repo", repo, "--quiet"]);
    assert.match(run(["history", "--repo", repo]).stdout, /1 run\(s\) recorded/);
    assert.match(run(["history", "--repo", repo, "--clear"]).stdout, /History cleared/);
    assert.match(run(["history", "--repo", repo]).stdout, /No history yet/);
  } finally { cleanup(repo); }
});

test("--window limits how many of the most recent runs computeInsights summarizes", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/a.js", "export function f() { return 0; }\n");
    commit(repo, "initial");
    for (let i = 1; i <= 4; i++) {
      git(repo, ["checkout", "-q", "-b", `feature/${i}`]);
      write(repo, "src/a.js", `export function f() { return ${i}; }\n`);
      commit(repo, `tweak ${i}`);
      run(["analyze", "--repo", repo, "--quiet"]);
      git(repo, ["checkout", "-q", "main"]);
    }
    const out = JSON.parse(run(["history", "--repo", repo, "--output", "json", "--window", "2"]).stdout);
    assert.strictEqual(out.insights.total, 4);
    assert.strictEqual(out.insights.window, 2);
  } finally { cleanup(repo); }
});
