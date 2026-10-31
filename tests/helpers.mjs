// Shared test helpers: build real, temporary git repositories (no mocks of git).
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });

export function makeRepo() {
  const repo = mkdtempSync(path.join(tmpdir(), "fallout-test-"));
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["config", "user.email", "test@test.local"]);
  git(repo, ["config", "user.name", "Test"]);
  return repo;
}

export function write(repo, rel, text) {
  const abs = path.join(repo, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, text);
}

export function commit(repo, message) {
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", message]);
}

export const cleanup = (repo) => rmSync(repo, { recursive: true, force: true });

// pricing.js / checkout.js: signature changed, caller not updated, no test -> HIGH / BLOCK
export function signatureBreakRepo() {
  const repo = makeRepo();
  write(repo, "src/pricing.js", "export function calculateTotal(items) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}\n");
  write(repo, "src/checkout.js", "import { calculateTotal } from './pricing.js';\nexport function checkout(cart) {\n  return calculateTotal(cart.items);\n}\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/moneda"]);
  write(repo, "src/pricing.js", "export function calculateTotal(items, currency) {\n  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);\n  return { amount: subtotal, currency };\n}\n");
  commit(repo, "feat: currency");
  return repo;
}

// a new export in a module nobody imports and no test reaches -> MEDIUM / REVIEW
export function uncoveredRepo() {
  const repo = makeRepo();
  write(repo, "src/standalone.js", "export function add(a, b) {\n  return a + b;\n}\n");
  commit(repo, "initial");
  git(repo, ["checkout", "-q", "-b", "feature/sub"]);
  write(repo, "src/standalone.js", "export function add(a, b) {\n  return a + b;\n}\nexport function subtract(a, b) {\n  return a - b;\n}\n");
  commit(repo, "feat: subtract");
  return repo;
}
