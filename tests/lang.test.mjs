import test from "node:test";
import assert from "node:assert";
import { langOf, isTestFile, jsExports, pyExports, extractEnv } from "../src/core/lang.mjs";

test("langOf identifies JS/TS and Python files, ignores the rest", () => {
  assert.strictEqual(langOf("src/pricing.js"), "js");
  assert.strictEqual(langOf("src/pricing.ts"), "js");
  assert.strictEqual(langOf("src/Component.tsx"), "js");
  assert.strictEqual(langOf("models.py"), "py");
  assert.strictEqual(langOf("README.md"), null);
  assert.strictEqual(langOf("styles.css"), null);
});

test("isTestFile recognizes common JS and Python test conventions", () => {
  assert.ok(isTestFile("tests/checkout.test.js"));
  assert.ok(isTestFile("src/__tests__/foo.js"));
  assert.ok(isTestFile("test_models.py"));
  assert.ok(isTestFile("models_test.py"));
  assert.ok(!isTestFile("src/checkout.js"));
});

test("jsExports finds a named export and its parameter signature", () => {
  const src = "export function calculateTotal(items, currency) { return 0; }";
  const { names, sigs } = jsExports(src);
  assert.ok(names.has("calculateTotal"));
  assert.strictEqual(sigs.get("calculateTotal"), "items, currency");
});

test("pyExports finds a def and its signature", () => {
  const src = "def calculate_total(items, currency):\n    return 0\n";
  const { names, sigs } = pyExports(src);
  assert.ok(names.has("calculate_total"));
  assert.strictEqual(sigs.get("calculate_total"), "items, currency");
});

test("extractEnv pulls process.env.X references out of a line", () => {
  const found = extractEnv('const key = process.env.STRIPE_SECRET_KEY;');
  assert.ok(found.includes("STRIPE_SECRET_KEY"));
});
