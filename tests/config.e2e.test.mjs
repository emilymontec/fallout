// End-to-end: real git repos + a real fallout.config.json, checking that each setting changes the result.
import test from "node:test";
import assert from "node:assert";
import { analyze } from "../src/core/analyze.mjs";
import { makeRepo, write, commit, git, cleanup, signatureBreakRepo, uncoveredRepo } from "./helpers.mjs";

const run = (repo, cfg) => {
  if (cfg) write(repo, "fallout.config.json", JSON.stringify(cfg));
  return analyze(repo, { writeExclude: false });
};

test("defaults: the signature break is HIGH/BLOCK and the uncovered change is MEDIUM/REVIEW", () => {
  const a = signatureBreakRepo(), b = uncoveredRepo();
  try {
    assert.strictEqual(run(a).verdict, "BLOCK");
    const r = run(b);
    assert.deepStrictEqual([r.risk, r.verdict], ["MEDIUM", "REVIEW"]);
    assert.strictEqual(r.config.file, null);
  } finally { cleanup(a); cleanup(b); }
});

test("blockingRisk MEDIUM turns a MEDIUM risk into BLOCK; NONE caps a HIGH risk at REVIEW", () => {
  const a = signatureBreakRepo(), b = uncoveredRepo();
  try {
    const m = run(b, { blockingRisk: "MEDIUM" });
    assert.deepStrictEqual([m.risk, m.verdict], ["MEDIUM", "BLOCK"]);
    assert.strictEqual(m.config.file, "fallout.config.json");
    const n = run(a, { blockingRisk: "NONE" });
    assert.deepStrictEqual([n.risk, n.verdict], ["HIGH", "REVIEW"], "the risk level is still reported honestly");
  } finally { cleanup(a); cleanup(b); }
});

test("ignorePatterns removes files from the whole analysis", () => {
  const a = signatureBreakRepo();
  try {
    const all = run(a, { ignorePatterns: ["src/pricing.js"] });
    assert.strictEqual(all.skipped, true, "the only changed file is ignored, so there is nothing to analyze");
    const consumerOnly = run(a, { ignorePatterns: ["checkout.js"] });
    assert.notStrictEqual(consumerOnly.risk, "HIGH", "without its caller the signature change has no confirmed usage");
  } finally { cleanup(a); }
});

test("languages limits which languages are analyzed", () => {
  const a = signatureBreakRepo();
  try {
    const py = run(a, { languages: ["python"] });
    assert.strictEqual(py.verdict, "OK");
    assert.strictEqual(py.touched.length, 0);
    const ts = run(a, { languages: ["typescript"] });
    assert.strictEqual(ts.touched.length, 0, ".js files are not typescript");
    assert.strictEqual(run(a, { languages: ["javascript"] }).verdict, "BLOCK");
  } finally { cleanup(a); }
});

test("customRules.apiFiles: a breaking change in a public API file is HIGH even with no usage found", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/api.js", "export function ping() {\n  return 'pong';\n}\nexport function legacy() {\n  return 1;\n}\n");
    commit(repo, "initial");
    git(repo, ["checkout", "-q", "-b", "feature/drop"]);
    write(repo, "src/api.js", "export function ping() {\n  return 'pong';\n}\n");
    commit(repo, "remove legacy");
    const plain = run(repo);
    assert.notStrictEqual(plain.verdict, "BLOCK");
    const api = run(repo, { customRules: { apiFiles: ["src/api.js"] } });
    assert.strictEqual(api.verdict, "BLOCK");
    assert.ok(api.reasons.some((x) => /public API/.test(x)), JSON.stringify(api.reasons));
  } finally { cleanup(repo); }
});

test("customRules.coreFiles: a covered, non-breaking change to a core file that others use becomes REVIEW", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/core.js", "export function add(a, b) {\n  return a + b;\n}\n");
    write(repo, "src/app.js", "import { add } from './core.js';\nexport const total = add(1, 2);\n");
    write(repo, "tests/core.test.js", "import { add } from '../src/core.js';\nconsole.assert(add(1, 2) === 3);\n");
    commit(repo, "initial");
    git(repo, ["checkout", "-q", "-b", "feature/tweak"]);
    write(repo, "src/core.js", "export function add(a, b) {\n  return a + b + 0;\n}\n");
    commit(repo, "tweak");
    assert.strictEqual(run(repo).verdict, "OK");
    const core = run(repo, { customRules: { coreFiles: ["src/core.js"] } });
    assert.strictEqual(core.verdict, "REVIEW");
    assert.ok(core.reasons.some((x) => /core/.test(x)));
  } finally { cleanup(repo); }
});
