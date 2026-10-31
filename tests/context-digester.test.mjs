import test from "node:test";
import assert from "node:assert";
import { gatherDocs, digestContext, renderContextMarkdown, SYSTEM_PROMPT } from "../src/agents/context-digester.mjs";

const reader = (map) => (f) => map[f] ?? "";
const fakeProvider = (reply, name = "fake") => ({ name, complete: async () => reply });
const throwingProvider = (err, name = "fake") => ({ name, complete: async () => { throw err instanceof Error ? err : new Error(err); } });

test("gatherDocs picks README/ARCHITECTURE/CONTRIBUTING and docs/adr files, capped by size", () => {
  const files = ["README.md", "CONTRIBUTING.md", "docs/architecture.md", "src/index.js", "adrs/0001-use-postgres.md"];
  const map = Object.fromEntries(files.map((f) => [f, `content of ${f}`.padEnd(50, ".")]));
  const { text, files: used } = gatherDocs(files, reader(map));
  assert.deepStrictEqual(used.sort(), ["README.md", "CONTRIBUTING.md", "docs/architecture.md", "adrs/0001-use-postgres.md"].sort());
  assert.ok(!used.includes("src/index.js"));
  assert.match(text, /## README\.md/);
});

test("gatherDocs stops once the total text would exceed the cap", () => {
  const files = ["README.md", "ARCHITECTURE.md"];
  const map = { "README.md": "x".repeat(50), "ARCHITECTURE.md": "y".repeat(50) };
  const { files: used } = gatherDocs(files, reader(map), 60);
  assert.deepStrictEqual(used, ["README.md"]);
});

test("digestContext with no provider returns the heuristic result untouched", async () => {
  const files = ["package.json"];
  const read = reader({ "package.json": JSON.stringify({ main: "index.js" }) });
  const r = await digestContext({ files, read, provider: null });
  assert.strictEqual(r.type, "library");
  assert.strictEqual(r.source, "heuristic");
  assert.deepStrictEqual(r.conventions, []);
});

test("digestContext with a provider but no docs skips the AI call and notes why", async () => {
  const files = ["package.json"];
  const read = reader({ "package.json": JSON.stringify({ main: "index.js" }) });
  let called = false;
  const provider = { name: "x", complete: async () => { called = true; return "{}"; } };
  const r = await digestContext({ files, read, provider });
  assert.strictEqual(called, false);
  assert.strictEqual(r.source, "heuristic");
  assert.match(r.note, /no README/);
});

test("digestContext parses a valid AI response, even wrapped in prose or fences", async () => {
  const files = ["package.json", "README.md"];
  const read = reader({ "package.json": JSON.stringify({ main: "index.js" }), "README.md": "This is a payments library used by checkout." });
  const good = { type: "library", confidence: 0.92, conventions: ["uses conventional commits"], constraints: ["never remove a public export without a deprecation"] };
  const r = await digestContext({ files, read, provider: fakeProvider(`Sure, here it is:\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\``, "claude") });
  assert.strictEqual(r.source, "ai");
  assert.strictEqual(r.provider, "claude");
  assert.strictEqual(r.type, "library");
  assert.strictEqual(r.confidence, 0.92);
  assert.deepStrictEqual(r.constraints, good.constraints);
  assert.deepStrictEqual(r.docsRead, ["README.md"]);
});

test("digestContext falls back to the heuristic when the AI response is not JSON or fails validation", async () => {
  const files = ["README.md"];
  const read = reader({ "README.md": "some docs here, long enough to be sent to the model for sure" });
  const notJson = await digestContext({ files, read, provider: fakeProvider("I cannot help with that.") });
  assert.strictEqual(notJson.source, "heuristic");
  assert.match(notJson.note, /did not return JSON/);

  const badType = await digestContext({ files, read, provider: fakeProvider(JSON.stringify({ type: "spaceship", confidence: 0.5 })) });
  assert.strictEqual(badType.source, "heuristic");
  assert.match(badType.note, /"type" must be one of/);

  const badConfidence = await digestContext({ files, read, provider: fakeProvider(JSON.stringify({ type: "library", confidence: 5 })) });
  assert.match(badConfidence.note, /"confidence" must be/);
});

test("digestContext never throws when the provider itself fails (network, no credentials, etc.)", async () => {
  const files = ["README.md"];
  const read = reader({ "README.md": "docs long enough to be sent along to a model for classification" });
  const r = await digestContext({ files, read, provider: throwingProvider("could not reach the Claude API", "claude") });
  assert.strictEqual(r.source, "heuristic");
  assert.match(r.note, /AI refinement unavailable/);
  assert.match(r.note, /could not reach the Claude API/);
});

test("SYSTEM_PROMPT demands strict JSON and lists the allowed types", () => {
  assert.match(SYSTEM_PROMPT, /STRICT JSON/);
  for (const t of ["library", "api", "cli", "webapp", "monorepo", "unknown"]) assert.ok(SYSTEM_PROMPT.includes(t));
});

test("renderContextMarkdown shows type, confidence, source and the optional sections", () => {
  const md = renderContextMarkdown({ type: "api", confidence: 0.8, source: "ai", provider: "claude", signals: ["uses flask"], conventions: ["pytest"], constraints: ["keep /v1 routes stable"], docsRead: ["README.md"], note: undefined });
  assert.match(md, /\*\*Type:\*\* `api` \(confidence 0\.8, source: ai \/ claude\)/);
  assert.match(md, /keep \/v1 routes stable/);
  assert.match(md, /pytest/);
});
