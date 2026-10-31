import test from "node:test";
import assert from "node:assert";
import { esc, uniq, norm, toPosix, stamp, cleanSpawnEnv, tryJson } from "../src/utils/util.mjs";

test("esc escapes regex special characters", () => {
  assert.strictEqual(esc("a.b*c"), "a\\.b\\*c");
  assert.strictEqual(esc("plain"), "plain");
});

test("uniq removes duplicates while keeping order", () => {
  assert.deepStrictEqual(uniq(["a", "b", "a", "c", "b"]), ["a", "b", "c"]);
  assert.deepStrictEqual(uniq([]), []);
});

test("norm collapses whitespace and trims a trailing comma", () => {
  assert.strictEqual(norm("  items,   currency  ,  "), "items, currency");
  assert.strictEqual(norm("a\n\tb"), "a b");
});

test("toPosix converts backslashes to forward slashes", () => {
  assert.strictEqual(toPosix("src\\core\\analyze.mjs"), "src/core/analyze.mjs");
  assert.strictEqual(toPosix("already/posix"), "already/posix");
});

test("stamp produces a filesystem-safe timestamp (no ':' or '.')", () => {
  const s = stamp();
  assert.ok(!s.includes(":"), `expected no colons in ${s}`);
  assert.ok(!s.includes("."), `expected no dots in ${s}`);
});

test("cleanSpawnEnv strips npm_*, INIT_CWD and NODE_TEST_CONTEXT so a nested test/npm run is not confused by the parent", () => {
  const env = { PATH: "/bin", npm_package_name: "fallout", npm_config_prefix: "/x", INIT_CWD: "/y", NODE_TEST_CONTEXT: "child-v8", HOME: "/home/x" };
  assert.deepStrictEqual(cleanSpawnEnv(env), { PATH: "/bin", HOME: "/home/x" });
  assert.deepStrictEqual(cleanSpawnEnv({}), {});
});

test("tryJson parses valid JSON and returns null for missing/invalid content", () => {
  const read = (f) => ({ "a.json": '{"x":1}', "bad.json": "{ not json" }[f] ?? "");
  assert.deepStrictEqual(tryJson(read, "a.json"), { x: 1 });
  assert.strictEqual(tryJson(read, "bad.json"), null);
  assert.strictEqual(tryJson(read, "missing.json"), null);
});
