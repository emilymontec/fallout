// End-to-end test: builds a real temporary git repo reproducing the
// pricing.js / checkout.js scenario (signature changed, caller not updated,
// no test reaches the change) and checks that analyze() calls it correctly.
import test from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { analyze } from "../src/core/analyze.mjs";
import { componentOf } from "../src/core/analyze.mjs";

function git(repo, args) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
}

function makeRepo() {
  const repo = mkdtempSync(path.join(tmpdir(), "fallout-e2e-"));
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["config", "user.email", "test@test.local"]);
  git(repo, ["config", "user.name", "Test"]);
  mkdirSync(path.join(repo, "src"));
  mkdirSync(path.join(repo, "tests"));
  return repo;
}

test("analyze() flags a changed function signature still called with the old shape (BLOCK)", () => {
  const repo = makeRepo();
  try {
    writeFileSync(path.join(repo, "src", "pricing.js"), `export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\n`);
    writeFileSync(path.join(repo, "src", "checkout.js"), `import { calculateTotal } from './pricing.js';\nexport function checkout(cart) {\n  return calculateTotal(cart.items);\n}\n`);
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "initial"]);
    git(repo, ["checkout", "-q", "-b", "feature/moneda"]);
    writeFileSync(path.join(repo, "src", "pricing.js"), `export function calculateTotal(items, currency) {\n  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);\n  return { amount: subtotal, currency };\n}\n`);
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "feat: add currency support"]);

    const result = analyze(repo, { writeExclude: false });

    assert.strictEqual(result.risk, "HIGH");
    assert.strictEqual(result.verdict, "BLOCK");
    assert.ok(
      result.reasons.some((r) => r.includes("signature changed")),
      `expected a signature-change reason, got: ${JSON.stringify(result.reasons)}`
    );
    assert.ok(result.coverage.uncoveredChanged.length > 0, "expected the change to be reported as uncovered by tests");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("analyze() reports OK / no downstream impact for an isolated, covered change", () => {
  const repo = makeRepo();
  try {
    writeFileSync(path.join(repo, "src", "standalone.js"), `export function add(a, b) {\n  return a + b;\n}\n`);
    writeFileSync(path.join(repo, "tests", "standalone.test.js"), `import { add } from '../src/standalone.js';\nconsole.assert(add(1, 2) === 3);\n`);
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "initial"]);
    git(repo, ["checkout", "-q", "-b", "feature/safe"]);
    writeFileSync(path.join(repo, "src", "standalone.js"), `export function add(a, b) {\n  return a + b; // no-op comment change\n}\n`);
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "docs: add comment"]);

    const result = analyze(repo, { writeExclude: false });

    assert.strictEqual(result.risk, "LOW");
    assert.strictEqual(result.verdict, "OK");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("componentOf groups files under common root folders (services/packages/apps/src/...)", () => {
  assert.strictEqual(componentOf("README.md"), "root");
  assert.strictEqual(componentOf("src/pricing.js"), "src");
  assert.strictEqual(componentOf("services/billing/src/pricing.js"), "services/billing");
  assert.strictEqual(componentOf("packages/ui/Button.tsx"), "packages/ui");
});
