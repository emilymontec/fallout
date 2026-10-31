// Phase 6: the engine adapts once it knows the project type (explicit, or from the digester).
import test from "node:test";
import assert from "node:assert";
import { analyze } from "../src/core/analyze.mjs";
import { digestContext } from "../src/agents/context-digester.mjs";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

// a library: package.json#main, a renamed export with no caller inside the repo at all
function libraryRepo() {
  const repo = makeRepo();
  write(repo, "package.json", JSON.stringify({ name: "mylib", main: "src/index.js" }));
  write(repo, "src/index.js", "export function add(a, b) {\n  return a + b;\n}\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/rename"]);
  write(repo, "src/index.js", "export function sum(a, b) {\n  return a + b;\n}\n");
  commit(repo, "rename add -> sum");
  return repo;
}

test("plain analyze (no projectType) does not flag a removed export nobody in the repo uses", () => {
  const repo = libraryRepo();
  try {
    const r = analyze(repo, { writeExclude: false });
    assert.notStrictEqual(r.verdict, "BLOCK", "no public-API rule applies without a detected/declared projectType");
    assert.ok(!r.breaking.removedExports[0]?.publicApi);
    assert.strictEqual(r.projectType, null);
  } finally { cleanup(repo); }
});

test("projectType: library (explicit) treats every export as public API, even with zero in-repo callers", () => {
  const repo = libraryRepo();
  try {
    const r = analyze(repo, { writeExclude: false, resolvedConfig: { config: { ...baseCfg(), projectType: "library" }, file: null } });
    assert.strictEqual(r.verdict, "BLOCK");
    assert.strictEqual(r.risk, "HIGH");
    assert.ok(r.reasons.some((x) => /projectType=library/.test(x)));
    assert.strictEqual(r.breaking.removedExports[0].publicApi, true);
  } finally { cleanup(repo); }
});

test("customRules.apiFiles, if set, wins over the library-wide broadening", () => {
  const repo = libraryRepo();
  try {
    const cfg = { ...baseCfg(), projectType: "library", customRules: { apiFiles: ["src/other.js"], coreFiles: [] } };
    const r = analyze(repo, { writeExclude: false, resolvedConfig: { config: cfg, file: null } });
    assert.notStrictEqual(r.verdict, "BLOCK");
    assert.strictEqual(r.breaking.removedExports[0].publicApi, false);
  } finally { cleanup(repo); }
});

test("opts.context from the digester sets projectType when cfg.projectType was not set explicitly, and cfg wins when it was", async () => {
  const repo = libraryRepo();
  try {
    const files = ["package.json", "src/index.js"];
    const read = (f) => (f === "package.json" ? '{"main":"src/index.js"}' : "");
    const context = await digestContext({ files, read, provider: null }); // heuristic -> library
    assert.strictEqual(context.type, "library");

    const viaContext = analyze(repo, { writeExclude: false, context, resolvedConfig: { config: baseCfg(), file: null } });
    assert.strictEqual(viaContext.verdict, "BLOCK");
    assert.strictEqual(viaContext.projectType, "library");
    assert.strictEqual(viaContext.context.source, "heuristic");

    const overridden = analyze(repo, { writeExclude: false, context, resolvedConfig: { config: { ...baseCfg(), projectType: "api" }, file: null } });
    assert.strictEqual(overridden.projectType, "api", "explicit cfg.projectType wins over the digester");
  } finally { cleanup(repo); }
});

test("projectType: monorepo raises a cross-component dependency from a REVIEW-level to a BLOCK-level reason", () => {
  const repo = makeRepo();
  try {
    write(repo, "packages/a/src/util.js", "export function helper() {\n  return 1;\n}\n");
    write(repo, "packages/b/src/index.js", "import { helper } from '../../a/src/util.js';\nexport const x = helper();\n");
    write(repo, "packages/b/tests/index.test.js", "import { x } from '../src/index.js';\nconsole.assert(x === 1);\n");
    commit(repo, "initial");
    git(repo, ["checkout", "-q", "-b", "feature/tweak"]);
    write(repo, "packages/a/src/util.js", "export function helper() {\n  return 2;\n}\n");
    commit(repo, "tweak");
    const plain = analyze(repo, { writeExclude: false });
    assert.strictEqual(plain.verdict, "REVIEW");
    const mono = analyze(repo, { writeExclude: false, resolvedConfig: { config: { ...baseCfg(), projectType: "monorepo" }, file: null } });
    assert.strictEqual(mono.verdict, "BLOCK");
    assert.ok(mono.reasons.some((x) => /monorepo/.test(x)));
  } finally { cleanup(repo); }
});

function baseCfg() {
  return { ignorePatterns: [], languages: ["javascript", "typescript", "python"], blockingRisk: "HIGH", customRules: { apiFiles: [], coreFiles: [] }, cascadeDepth: 3, projectType: null, ai: { provider: null, model: null, baseUrl: null } };
}
