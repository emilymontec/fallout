// Phase 5: PR comment client, GitHub Action definition, workflows and the CI demo.
import test from "node:test";
import assert from "node:assert";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { upsertComment, prNumberFromEvent, GitHubError } from "../src/ci/pr-comment.mjs";
import { MARKER } from "../src/output/github.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const yml = (rel) => parse(readFileSync(path.join(ROOT, rel), "utf8"));

// minimal fake of the GitHub REST API
function fakeGitHub(initial = []) {
  const comments = [...initial];
  const calls = [];
  const fetchImpl = async (url, { method, body, headers }) => {
    calls.push({ method, url, headers });
    const u = new URL(url);
    const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
    if (method === "GET") { const page = Number(u.searchParams.get("page")); return json(comments.slice((page - 1) * 100, page * 100)); }
    if (method === "POST") { const c = { id: comments.length + 1, body: JSON.parse(body).body, html_url: `https://x/c/${comments.length + 1}` }; comments.push(c); return json(c, 201); }
    if (method === "PATCH") { const c = comments.find((x) => u.pathname.endsWith(`/${x.id}`)); c.body = JSON.parse(body).body; return json(c); }
    return json({}, 404);
  };
  return { comments, calls, fetchImpl };
}
const base = { token: "t", repo: "o/r", pr: 7, body: `${MARKER}\nreport 1` };

test("upsertComment creates a comment the first time and updates the same one afterwards", async () => {
  const gh = fakeGitHub([{ id: 1, body: "someone else's comment" }]);
  assert.strictEqual((await upsertComment({ ...base, fetchImpl: gh.fetchImpl })).action, "created");
  assert.strictEqual(gh.comments.length, 2);
  const second = await upsertComment({ ...base, body: `${MARKER}\nreport 2`, fetchImpl: gh.fetchImpl });
  assert.strictEqual(second.action, "updated");
  assert.strictEqual(gh.comments.length, 2, "no duplicate comment");
  assert.match(gh.comments[1].body, /report 2/);
  assert.strictEqual(gh.comments[0].body, "someone else's comment");
  assert.ok(gh.calls.every((c) => c.headers.Authorization === "Bearer t"));
});

test("upsertComment finds its comment beyond the first page and adds the marker when missing", async () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, body: i === 110 ? `${MARKER} old` : "noise" }));
  const gh = fakeGitHub(many);
  const r = await upsertComment({ ...base, body: "no marker here", fetchImpl: gh.fetchImpl });
  assert.strictEqual(r.action, "updated");
  assert.ok(gh.comments[110].body.startsWith(MARKER));
});

test("upsertComment validates its inputs and surfaces API errors with their status", async () => {
  await assert.rejects(upsertComment({ ...base, token: "" }), (e) => e instanceof GitHubError && e.status === 401);
  await assert.rejects(upsertComment({ ...base, repo: "nope" }), /invalid repository/);
  await assert.rejects(upsertComment({ ...base, pr: 0 }), /invalid pull request/);
  const forbidden = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(upsertComment({ ...base, fetchImpl: forbidden }), (e) => e.status === 403);
});

test("prNumberFromEvent reads pull_request events and tolerates anything else", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-ev-"));
  try {
    const f = path.join(dir, "e.json");
    writeFileSync(f, JSON.stringify({ pull_request: { number: 42 } }));
    assert.strictEqual(prNumberFromEvent(f), 42);
    writeFileSync(f, JSON.stringify({ ref: "refs/heads/main" }));
    assert.strictEqual(prNumberFromEvent(f), null);
    writeFileSync(f, "not json");
    assert.strictEqual(prNumberFromEvent(f), null);
    assert.strictEqual(prNumberFromEvent(undefined), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("pr-comment CLI skips quietly outside a pull request and never fails a fork PR by default", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-pc-"));
  try {
    const body = path.join(dir, "r.md");
    writeFileSync(body, `${MARKER}\nhi`);
    const run = (args, env) => spawnSync(process.execPath, [path.join(ROOT, "bin", "guardian.mjs"), "pr-comment", ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
    const push = run(["--file", body], {});
    assert.strictEqual(push.status, 0);
    assert.match(push.stderr, /not a pull request event/);
    const noToken = run(["--file", body, "--pr", "1", "--repo", "o/r"], {});
    assert.strictEqual(noToken.status, 0);
    assert.match(noToken.stderr, /could not post the PR comment/);
    assert.strictEqual(run(["--file", body, "--pr", "1", "--repo", "o/r", "--strict"], {}).status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("action.yml is a composite action with the documented inputs and outputs", () => {
  const a = yml("action.yml");
  assert.strictEqual(a.runs.using, "composite");
  for (const k of ["compare", "fail-on-block", "comment", "config", "run-tests", "github-token", "node-version"]) assert.ok(a.inputs[k], `input ${k}`);
  assert.deepStrictEqual(Object.keys(a.outputs).sort(), ["risk", "verdict"]);
  assert.ok(a.runs.steps.every((s) => s.uses || s.shell), "every run step needs a shell in a composite action");
  const script = a.runs.steps.map((s) => s.run ?? "").join("\n");
  assert.match(script, /--exit-code/);
  assert.match(script, /pr-comment/);
  assert.ok(!/\$\{\{\s*inputs\./.test(script), "inputs must reach scripts through env vars, never interpolated into shell");
});

test("both workflows check out full history, can write PR comments and use the action", () => {
  for (const [file, uses] of [[".github/workflows/fallout.yml", "./"], ["examples/github-actions/fallout.yml", "emilymontec/fallout@main"]]) {
    const w = yml(file);
    assert.ok(w.on.pull_request !== undefined, file);
    assert.strictEqual(w.permissions["pull-requests"], "write", file);
    const steps = Object.values(w.jobs)[0].steps;
    assert.strictEqual(steps.find((s) => s.uses?.startsWith("actions/checkout")).with["fetch-depth"], 0, file);
    assert.ok(steps.some((s) => s.uses === uses), `${file} should use ${uses}`);
  }
});

test("the CI test workflow runs on Node 18, 20 and 22", () => {
  assert.deepStrictEqual(yml(".github/workflows/ci.yml").jobs.test.strategy.matrix["node-version"], ["18.x", "20.x", "22.x"]);
});

test("examples/ci-demo/setup.sh builds a repo where fallout says BLOCK", { skip: spawnSync("bash", ["-c", "true"]).status !== 0 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-demo-"));
  try {
    const target = path.join(dir, "demo");
    const s = spawnSync("bash", [path.join(ROOT, "examples", "ci-demo", "setup.sh"), target], { encoding: "utf8" });
    assert.strictEqual(s.status, 0, s.stderr);
    const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "guardian.mjs"), "analyze", "--repo", target, "--compare", "main", "--json", "--quiet"], { encoding: "utf8" });
    const out = JSON.parse(r.stdout);
    assert.strictEqual(out.verdict, "BLOCK");
    assert.ok(out.findings.some((f) => f.evidence.some((e) => e.file === "src/checkout.js")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
