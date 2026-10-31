// Phase 14: fallout registers itself as a https://pre-commit.com hook via .pre-commit-hooks.yaml,
// independent of (and in addition to) its own `fallout install-hook` (docs/ci.md).
import test from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hooks = parse(readFileSync(path.join(ROOT, ".pre-commit-hooks.yaml"), "utf8"));

test(".pre-commit-hooks.yaml is a list with exactly one hook, matching pre-commit's schema", () => {
  assert.ok(Array.isArray(hooks));
  assert.strictEqual(hooks.length, 1);
});

test("the hook declares every field pre-commit requires, with sane values", () => {
  const h = hooks[0];
  for (const key of ["id", "name", "entry", "language"]) assert.ok(typeof h[key] === "string" && h[key].length, key);
  assert.strictEqual(h.id, "fallout");
  assert.strictEqual(h.language, "node", "node language lets pre-commit provision Node itself, no extra install step for the user");
  assert.strictEqual(h.pass_filenames, false, "fallout reads the staged diff itself; passing a file list would be meaningless");
});

test("entry calls the package's own published bin name, not a relative file path", () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const binName = hooks[0].entry.split(" ")[0];
  assert.ok(binName in pkg.bin, `"${binName}" must be a key in package.json#bin for pre-commit's node language to find it on PATH`);
});

test("entry uses --working (staged changes) and --exit-code, so BLOCK actually fails the hook", () => {
  assert.match(hooks[0].entry, /--working\b/);
  assert.match(hooks[0].entry, /--exit-code\b/);
});
