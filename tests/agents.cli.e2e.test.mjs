// Phases 6/7 wired into the real CLI: `fallout context` and the new flags on `analyze`.
import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "guardian.mjs");
const run = (args, env) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, ...env } });

function libraryRepo() {
  const repo = makeRepo();
  write(repo, "package.json", JSON.stringify({ name: "mylib", main: "src/index.js" }));
  write(repo, "README.md", "# mylib\nA small library used by other services.\n");
  write(repo, "src/index.js", "export function add(a, b) {\n  return a + b;\n}\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/rename"]);
  write(repo, "src/index.js", "export function sum(a, b) {\n  return a + b;\n}\n");
  commit(repo, "rename add -> sum");
  return repo;
}

test("`fallout context` classifies offline by default (no --with-ai, no network) and writes context.md/json", () => {
  const repo = libraryRepo();
  try {
    const r = run(["context", "--repo", repo]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stderr, /--with-ai was not given/);
    assert.match(r.stdout, /\*\*Type:\*\* `library`/);
    assert.ok(existsSync(path.join(repo, ".guardian", "context.md")));
    const json = JSON.parse(readFileSync(path.join(repo, ".guardian", "context.json"), "utf8"));
    assert.strictEqual(json.type, "library");
    assert.strictEqual(json.source, "heuristic");
  } finally { cleanup(repo); }
});

test("`fallout context --output json` prints clean JSON matching the written file", () => {
  const repo = libraryRepo();
  try {
    const r = run(["context", "--repo", repo, "--output", "json"]);
    assert.strictEqual(r.status, 0);
    const out = JSON.parse(r.stdout);
    assert.strictEqual(out.type, "library");
  } finally { cleanup(repo); }
});

test("`fallout context --with-ai --ai-provider none` runs the AI step but resolves to no provider (heuristic result, no warning)", () => {
  const repo = libraryRepo();
  try {
    const r = run(["context", "--repo", repo, "--with-ai", "--ai-provider", "none", "--output", "json"]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!/not given/.test(r.stderr));
    assert.strictEqual(JSON.parse(r.stdout).source, "heuristic");
  } finally { cleanup(repo); }
});

test("`fallout context --with-ai --ai-provider claude` with no API key warns and falls back cleanly", () => {
  const repo = libraryRepo();
  try {
    const r = run(["context", "--repo", repo, "--with-ai", "--ai-provider", "claude"], { ANTHROPIC_API_KEY: "" });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stderr, /ANTHROPIC_API_KEY/);
    assert.match(r.stdout, /\*\*Type:\*\* `library`/);
  } finally { cleanup(repo); }
});

test("analyze --project-type library turns an unused removed export into a BLOCK through the real CLI", () => {
  const repo = libraryRepo();
  try {
    const plain = JSON.parse(run(["analyze", "--repo", repo, "--json", "--quiet"]).stdout);
    assert.notStrictEqual(plain.verdict, "BLOCK");
    const r = run(["analyze", "--repo", repo, "--project-type", "library", "--json", "--quiet", "--exit-code"]);
    assert.strictEqual(r.status, 2);
    const out = JSON.parse(r.stdout);
    assert.strictEqual(out.verdict, "BLOCK");
    assert.strictEqual(out.projectType, "library");
  } finally { cleanup(repo); }
});

test("analyze --with-ai --ai-provider none feeds the heuristic projectType into the same run", () => {
  const repo = libraryRepo();
  try {
    const out = JSON.parse(run(["analyze", "--repo", repo, "--with-ai", "--ai-provider", "none", "--json", "--quiet"]).stdout);
    assert.strictEqual(out.projectType, "library");
    assert.strictEqual(out.context.source, "heuristic");
    assert.strictEqual(out.verdict, "BLOCK");
  } finally { cleanup(repo); }
});

test("an invalid --project-type is rejected by the parser", () => {
  const r = run(["analyze", "--project-type", "spaceship"]);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /choices/);
});

test("--cascade-depth is validated and flows through fallout.config.json too", () => {
  const repo = makeRepo();
  try {
    write(repo, "a.txt", "x");
    commit(repo, "init");
    const bad = run(["analyze", "--repo", repo, "--cascade-depth", "99"]);
    assert.strictEqual(bad.status, 1);
    assert.match(bad.stderr, /cascade-depth/);
    write(repo, "fallout.config.json", JSON.stringify({ cascadeDepth: 2 }));
    const r = JSON.parse(run(["analyze", "--repo", repo, "--json", "--quiet"]).stdout);
    assert.strictEqual(r.config.cascadeDepth, 2);
  } finally { cleanup(repo); }
});

test("GitHub and HTML output surface the project type and cascading-impact findings", () => {
  const repo = libraryRepo();
  try {
    const gh = run(["analyze", "--repo", repo, "--project-type", "library", "--output", "github", "--quiet"]).stdout;
    assert.match(gh, /public API/);
    const html = run(["analyze", "--repo", repo, "--project-type", "library", "--output", "html", "--quiet"]).stdout;
    assert.match(html, /library/);
  } finally { cleanup(repo); }
});
