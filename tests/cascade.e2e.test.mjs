// Phase 7 (Impact Genealogist): cascades beyond the first level, weighted by depth.
import test from "node:test";
import assert from "node:assert";
import { analyze } from "../src/core/analyze.mjs";
import { makeRepo, write, commit, git, cleanup } from "./helpers.mjs";

// core.js <- mid1.js, mid2.js (direct, level 1) <- app1.js, app2.js (level 2) <- entry.js, entry2.js (level 3)
// everything lives under src/ so componentOf() treats it as one component (isolates the cascade logic
// from the separate "external component" bump).
function deepChainRepo() {
  const repo = makeRepo();
  write(repo, "src/core.js", "export function compute(x) {\n  return x + 1;\n}\n");
  write(repo, "src/mid1.js", "import { compute } from './core.js';\nexport const m1 = compute(1);\n");
  write(repo, "src/mid2.js", "import { compute } from './core.js';\nexport const m2 = compute(2);\n");
  write(repo, "src/app1.js", "import { m1 } from './mid1.js';\nexport const a1 = m1;\n");
  write(repo, "src/app2.js", "import { m2 } from './mid2.js';\nexport const a2 = m2;\n");
  write(repo, "src/entry1.js", "import { a1 } from './app1.js';\nconsole.log(a1);\n");
  write(repo, "src/entry2.js", "import { a2 } from './app2.js';\nconsole.log(a2);\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/tweak"]);
  write(repo, "src/core.js", "export function compute(x) {\n  return x + 2;\n}\n");
  commit(repo, "tweak compute");
  return repo;
}

test("a deep fan-out chain is traced past the first level and gets a weighted cascade score", () => {
  const repo = deepChainRepo();
  try {
    const r = analyze(repo, { writeExclude: false });
    const core = r.touched.find((t) => t.file === "src/core.js");
    assert.ok(core, "src/core.js should be touched");
    assert.strictEqual(core.cascade.direct, 2, "mid1.js and mid2.js are direct consumers");
    assert.strictEqual(core.cascade.indirectByLevel["2"], 2, "app1.js and app2.js at level 2");
    assert.strictEqual(core.cascade.indirectByLevel["3"], 2, "entry1.js and entry2.js at level 3 (depth defaults to 3)");
    // 2 (direct) + 2/2 (level 2) + 2/3 (level 3) = 3.67
    assert.strictEqual(core.cascade.weightedScore, 3.67);
    assert.ok(r.reasons.some((x) => /cascading impact/.test(x)));
  } finally { cleanup(repo); }
});

test("cascadeDepth from config/CLI controls how many levels are traced and weighed", () => {
  const repo = deepChainRepo();
  try {
    const shallow = analyze(repo, { writeExclude: false, resolvedConfig: { config: baseCfg({ cascadeDepth: 1 }), file: null } });
    const core = shallow.touched.find((t) => t.file === "src/core.js");
    assert.deepStrictEqual(core.cascade.indirectByLevel, {}, "depth 1 means direct consumers only, no indirect levels");
    assert.strictEqual(core.cascade.weightedScore, 2);

    const deep = analyze(repo, { writeExclude: false, resolvedConfig: { config: baseCfg({ cascadeDepth: 6 }), file: null } });
    const coreDeep = deep.touched.find((t) => t.file === "src/core.js");
    assert.ok(Object.keys(coreDeep.cascade.indirectByLevel).length >= 2);
  } finally { cleanup(repo); }
});

test("a shallow, low fan-out change has no cascading-impact reason", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/a.js", "export function one() {\n  return 1;\n}\n");
    write(repo, "src/b.js", "import { one } from './a.js';\nexport const b = one();\n");
    write(repo, "tests/a.test.js", "import { one } from '../src/a.js';\nconsole.assert(one() === 1);\n");
    commit(repo, "initial");
    git(repo, ["checkout", "-q", "-b", "feature/x"]);
    write(repo, "src/a.js", "export function one() {\n  return 1;\n}\nexport function two() {\n  return 2;\n}\n");
    commit(repo, "add two");
    const r = analyze(repo, { writeExclude: false });
    assert.ok(!r.reasons.some((x) => /cascading impact/.test(x)));
  } finally { cleanup(repo); }
});

test("test files never count toward direct or indirect cascade weight", () => {
  const repo = makeRepo();
  try {
    write(repo, "src/core.js", "export function compute(x) {\n  return x;\n}\n");
    write(repo, "src/mid.js", "import { compute } from './core.js';\nexport const m = compute(1);\n");
    write(repo, "tests/core.test.js", "import { compute } from '../src/core.js';\nconsole.assert(compute(1) === 1);\n");
    write(repo, "tests/mid.test.js", "import { m } from '../src/mid.js';\nconsole.assert(m === 1);\n");
    commit(repo, "initial");
    git(repo, ["checkout", "-q", "-b", "feature/x"]);
    write(repo, "src/core.js", "export function compute(x) {\n  return x + 1;\n}\n");
    commit(repo, "tweak");
    const r = analyze(repo, { writeExclude: false });
    const core = r.touched.find((t) => t.file === "src/core.js");
    assert.strictEqual(core.cascade.direct, 1, "only mid.js, not the two test files");
    assert.deepStrictEqual(core.cascade.indirectByLevel, {});
  } finally { cleanup(repo); }
});

function baseCfg(over = {}) {
  return { ignorePatterns: [], languages: ["javascript", "typescript", "python"], blockingRisk: "HIGH", customRules: { apiFiles: [], coreFiles: [] }, cascadeDepth: 3, projectType: null, ai: { provider: null, model: null, baseUrl: null }, ...over };
}
