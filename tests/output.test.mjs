import test from "node:test";
import assert from "node:assert";
import { analyze } from "../src/core/analyze.mjs";
import { renderMarkdown } from "../src/core/report.mjs";
import { OutputFactory, RESULT_SCHEMA, validate } from "../src/output/index.mjs";
import { MAX_COMMENT, MARKER } from "../src/output/github.mjs";
import { signatureBreakRepo, uncoveredRepo, cleanup } from "./helpers.mjs";

const bare = (over = {}) => ({
  project: "p", generatedAt: "2026-01-01T00:00:00.000Z", skipped: false, risk: "MEDIUM", verdict: "REVIEW",
  target: { label: "feature vs main" }, counts: { changedFiles: 1, code: 1, tests: 0, docs: 0 },
  reasons: ["docs / specs / config still describe values this change removed"], touched: [],
  breaking: { removedExports: [], signatureChanges: [], removedFields: [], removedRoutes: [] }, stale: [],
  spec: { files: [], undocumentedRoutes: [], removedDocumentedRoutes: [] }, env: { checkedAgainst: [], undocumented: [] },
  coverage: { testsChanged: [], uncoveredChanged: [], consumersWithoutTests: [] }, tests: { ran: false }, ...over,
});
const hostile = () => bare({
  stale: [{ literal: "<b>x</b>", hits: [{ file: "docs/<img src=x onerror=alert(1)>.md", line: 3, kind: "doc", inConsumer: false, text: "<script>alert(1)</script> | a|b" }] }],
});
const skipped = () => ({ project: "p", generatedAt: "2026-01-01T00:00:00.000Z", skipped: true, risk: "NONE", verdict: "NOTHING TO ANALYZE", reasons: ["no uncommitted changes"] });

test("OutputFactory knows every format and rejects unknown ones", () => {
  assert.deepStrictEqual(OutputFactory.formats, ["text", "markdown", "json", "html", "github"]);
  for (const f of OutputFactory.formats) assert.strictEqual(typeof OutputFactory.create(f).format, "function");
  assert.throws(() => OutputFactory.create("pdf"), /unknown output format "pdf"/);
});

test("every formatter renders a skipped result without throwing", () => {
  for (const f of OutputFactory.formats) assert.ok(OutputFactory.create(f).format(skipped()).length > 0, f);
});

test("text/markdown output is exactly the existing Markdown report", () => {
  const r = bare();
  assert.strictEqual(OutputFactory.create("text").format(r), renderMarkdown(r));
  assert.strictEqual(OutputFactory.create("markdown").format(r), renderMarkdown(r));
});

test("JSON output validates against the published schema, with file:line evidence", () => {
  const repo = signatureBreakRepo();
  try {
    const out = JSON.parse(OutputFactory.create("json").format(analyze(repo, { writeExclude: false })));
    assert.deepStrictEqual(validate(out, RESULT_SCHEMA), []);
    assert.strictEqual(out.schemaVersion, 1);
    assert.strictEqual(out.verdict, "BLOCK");
    assert.deepStrictEqual([out.summary.high, out.summary.medium], [1, 1]);
    const sig = out.findings.find((f) => f.type === "signature-change");
    assert.strictEqual(sig.severity, "HIGH");
    assert.ok(sig.evidence.length && sig.evidence.every((e) => typeof e.file === "string" && Number.isInteger(e.line)));
    assert.strictEqual(sig.file, "src/checkout.js");
    assert.ok(out.breaking && out.coverage && out.docsToRead, "raw sections AGENTS.md's roles read are still there");
  } finally { cleanup(repo); }
});

test("JSON output includes a cascading-impact finding when a touched file has a high weighted cascade score", () => {
  const touched = [{ file: "src/core.js", status: "modified", cascade: { direct: 2, indirectByLevel: { 2: 2, 3: 2 }, weightedScore: 3.67 }, consumers: [{ file: "src/mid1.js", line: null }] }];
  const out = JSON.parse(OutputFactory.create("json").format(bare({ touched })));
  const f = out.findings.find((x) => x.type === "cascading-impact");
  assert.ok(f, "expected a cascading-impact finding");
  assert.strictEqual(f.severity, "MEDIUM");
  assert.match(f.title, /weighted score 3\.67/);
  assert.match(f.title, /src\/core\.js/);
  assert.strictEqual(f.evidence[0].file, "src/mid1.js");
});

test("JSON output also validates for skipped results, and the validator catches violations", () => {
  const out = JSON.parse(OutputFactory.create("json").format(skipped()));
  assert.deepStrictEqual(validate(out, RESULT_SCHEMA), []);
  assert.deepStrictEqual(out.findings, []);
  const bad = { ...out, verdict: "MAYBE", findings: [{ id: "F1" }] };
  delete bad.project;
  const errors = validate(bad, RESULT_SCHEMA).join("\n");
  assert.match(errors, /missing required property "project"/);
  assert.match(errors, /verdict: must be one of/);
  assert.match(errors, /findings\[0\]: missing required property "severity"/);
});

test("HTML output is self-contained and escapes untrusted text", () => {
  const html = OutputFactory.create("html").format(hostile());
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /Content-Security-Policy/);
  assert.ok(!/<script/i.test(html), "no scripts at all");
  assert.ok(!html.includes("<img src=x"), "file names are escaped");
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!/(src|href)=["']https?:/i.test(html), "no external resources");
});

test("HTML output shows the verdict badge, findings and blast radius for a real break", () => {
  const repo = signatureBreakRepo();
  try {
    const html = OutputFactory.create("html").format(analyze(repo, { writeExclude: false }));
    assert.match(html, /<span class="badge high">BLOCK<\/span>/);
    assert.match(html, /src\/checkout\.js:3/);
    assert.match(html, /id="findings"/);
    assert.match(html, /<code>calculateTotal<\/code>/);
  } finally { cleanup(repo); }
});

test("GitHub output carries the update marker, a findings table and folded details", () => {
  const repo = uncoveredRepo();
  try {
    const md = OutputFactory.create("github").format(analyze(repo, { writeExclude: false }));
    assert.ok(md.startsWith(MARKER));
    assert.match(md, /\*\*Verdict:\*\* 🟠 \*\*REVIEW\*\*/);
    assert.match(md, /\| 🟠 \| No test reaches `src\/standalone\.js`/);
    assert.match(md, /<details><summary>Tests<\/summary>/);
  } finally { cleanup(repo); }
});

test("GitHub output escapes table pipes and never exceeds GitHub's comment limit", () => {
  const md = OutputFactory.create("github").format(bare({ breaking: { removedExports: [], signatureChanges: [], removedFields: [], removedRoutes: [{ method: "GET", path: "/a|b", file: "x.js", specFile: "openapi.yaml", specPath: "/a|b" }] } }));
  assert.ok(md.includes("/a\\|b"));
  const touched = Array.from({ length: 400 }, (_, i) => ({ file: `src/m${i}.js`, symbols: ["x".repeat(200)], consumers: Array.from({ length: 10 }, (_, j) => ({ file: `src/c${i}_${j}.js`, symbols: ["y".repeat(200)], viaBarrels: [], isTest: false })), indirect: [] }));
  const huge = OutputFactory.create("github").format(bare({ touched }));
  assert.ok(huge.length <= MAX_COMMENT + 200, `length ${huge.length}`);
  assert.match(huge, /comment truncated/);
});
