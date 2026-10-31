import test from "node:test";
import assert from "node:assert";
import { detectTestFramework, findExampleTest, inferTestPath, buildTestPrompt, proposeTests, FRAMEWORKS } from "../src/agents/test-oracle.mjs";

const reader = (map) => (f) => map[f] ?? "";

test("FRAMEWORKS lists the supported test runners", () => {
  assert.deepStrictEqual(FRAMEWORKS, ["node:test", "jest", "vitest", "mocha", "pytest", "unittest", "unknown"]);
});

test("detects node:test from an existing test file's own import, even with other deps present", () => {
  const files = ["package.json", "tests/a.test.js"];
  const map = { "package.json": JSON.stringify({ devDependencies: {} }), "tests/a.test.js": 'import test from "node:test";\ntest("x", () => {});\n' };
  const r = detectTestFramework({ files, read: reader(map) });
  assert.deepStrictEqual(r, { lang: "js", framework: "node:test", signal: "existing tests import node:test" });
});

test("detects jest from describe/it style + dependency, vitest and mocha from dependencies", () => {
  const jest = detectTestFramework({ files: ["package.json", "tests/a.test.js"], read: reader({ "package.json": JSON.stringify({ devDependencies: { jest: "29" } }), "tests/a.test.js": "describe('x', () => { it('y', () => {}); });" }) });
  assert.strictEqual(jest.framework, "jest");
  assert.strictEqual(detectTestFramework({ files: ["package.json"], read: reader({ "package.json": JSON.stringify({ devDependencies: { vitest: "1" } }) }) }).framework, "vitest");
  assert.strictEqual(detectTestFramework({ files: ["package.json"], read: reader({ "package.json": JSON.stringify({ devDependencies: { mocha: "10" } }) }) }).framework, "mocha");
});

test("detects pytest vs unittest from existing Python test files", () => {
  const pytest = detectTestFramework({ files: ["tests/test_a.py"], read: reader({ "tests/test_a.py": "def test_add():\n    assert 1 == 1\n" }) });
  assert.strictEqual(pytest.framework, "pytest");
  const unittest = detectTestFramework({ files: ["tests/test_a.py"], read: reader({ "tests/test_a.py": "import unittest\nclass T(unittest.TestCase):\n    pass\n" }) });
  assert.strictEqual(unittest.framework, "unittest");
});

test("falls back sensibly with no tests and no manifest at all: node:test for a JS repo, pytest otherwise", () => {
  assert.strictEqual(detectTestFramework({ files: ["package.json"], read: reader({ "package.json": "{}" }) }).framework, "node:test");
  assert.strictEqual(detectTestFramework({ files: ["src/app.py"], read: reader({}) }).framework, "pytest");
});

test("findExampleTest returns the first matching test file's content for the language, or null", () => {
  const files = ["src/a.js", "tests/a.test.js", "tests/b.test.py"];
  const read = reader({ "tests/a.test.js": "content-js" });
  assert.deepStrictEqual(findExampleTest(files, read, "js"), { file: "tests/a.test.js", content: "content-js" });
  assert.strictEqual(findExampleTest(["src/a.js"], read, "js"), null);
});

test("inferTestPath follows the project's own tests/ convention, or sits next to the source otherwise", () => {
  const withTestsDir = ["tests/other.test.js", "src/pricing.js"];
  assert.strictEqual(inferTestPath("src/pricing.js", withTestsDir, "js"), "tests/pricing.test.js");
  assert.strictEqual(inferTestPath("src/pricing.js", ["src/pricing.js"], "js"), "src/pricing.test.js");
  assert.strictEqual(inferTestPath("app/models.py", ["tests/test_other.py"], "py"), "tests/test_models.py");
  assert.strictEqual(inferTestPath("app/models.py", ["app/models.py"], "py"), "app/test_models.py");
});

test("buildTestPrompt names the file, symbols and framework, and includes the example style when given", () => {
  const { system, prompt } = buildTestPrompt({ sourceFile: "src/a.js", symbols: ["add"], sourceCode: "export function add(a,b){return a+b;}", framework: { lang: "js", framework: "jest" }, example: { file: "tests/x.test.js", content: "describe(...)" } });
  assert.match(system, /jest/);
  assert.match(system, /ONLY the test file's source code/);
  assert.match(prompt, /src\/a\.js/);
  assert.match(prompt, /add/);
  assert.match(prompt, /tests\/x\.test\.js/);
});

test("buildTestPrompt without an example says so explicitly instead of silently omitting it", () => {
  const { prompt } = buildTestPrompt({ sourceFile: "a.py", symbols: ["f"], sourceCode: "def f(): pass", framework: { lang: "py", framework: "pytest" }, example: null });
  assert.match(prompt, /No existing test file found/);
});

test("proposeTests with no provider returns a ready-to-paste prompt per target and no code", async () => {
  const files = ["src/pricing.js"];
  const read = reader({ "src/pricing.js": "export function total(items){return items.length;}" });
  const r = await proposeTests({ files, read, targets: [{ file: "src/pricing.js", symbols: ["total"] }], provider: null });
  assert.strictEqual(r.framework.framework, "node:test");
  assert.strictEqual(r.results[0].code, null);
  assert.match(r.results[0].prompt, /total/);
  assert.strictEqual(r.results[0].testPath, "src/pricing.test.js");
});

test("proposeTests with a provider returns generated code, stripped of markdown fences", async () => {
  const files = ["src/pricing.js"];
  const read = reader({ "src/pricing.js": "export function total(items){return items.length;}" });
  const provider = { name: "fake", complete: async () => "```js\nimport test from 'node:test';\ntest('x', () => {});\n```" };
  const r = await proposeTests({ files, read, targets: [{ file: "src/pricing.js", symbols: ["total"] }], provider });
  assert.strictEqual(r.results[0].code.trim(), "import test from 'node:test';\ntest('x', () => {});");
  assert.strictEqual(r.results[0].prompt, null);
});

test("proposeTests falls back to the prompt when the AI call itself fails, and never throws", async () => {
  const files = ["src/a.js"];
  const read = reader({ "src/a.js": "export const x = 1;" });
  const provider = { name: "fake", complete: async () => { throw new Error("network down"); } };
  const r = await proposeTests({ files, read, targets: [{ file: "src/a.js", symbols: ["x"] }], provider });
  assert.strictEqual(r.results[0].code, null);
  assert.match(r.results[0].note, /network down/);
  assert.ok(r.results[0].prompt);
});

test("proposeTests caps how many targets get processed and reports the rest as skipped", async () => {
  const files = ["a.js", "b.js", "c.js"];
  const read = reader({ "a.js": "x", "b.js": "y", "c.js": "z" });
  const targets = [{ file: "a.js", symbols: ["a"] }, { file: "b.js", symbols: ["b"] }, { file: "c.js", symbols: ["c"] }];
  const r = await proposeTests({ files, read, targets, provider: null, limit: 2 });
  assert.strictEqual(r.results.length, 2);
  assert.deepStrictEqual(r.skipped, ["c.js"]);
});
