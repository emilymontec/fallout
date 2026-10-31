import test from "node:test";
import assert from "node:assert";
import { classifyProject, PROJECT_TYPES } from "../src/agents/classify.mjs";

const files = (list) => {
  const set = new Set(list.map(([f]) => f));
  return { files: [...set], read: (f) => list.find(([n]) => n === f)?.[1] ?? "" };
};

test("PROJECT_TYPES lists the five known kinds plus unknown", () => {
  assert.deepStrictEqual(PROJECT_TYPES, ["library", "api", "cli", "webapp", "monorepo", "unknown"]);
});

test("a package.json#workspaces repo is a monorepo, highest priority", () => {
  const f = files([["package.json", JSON.stringify({ workspaces: ["packages/*"], bin: "x", dependencies: { express: "1" } })]]);
  assert.strictEqual(classifyProject(f).type, "monorepo");
  assert.strictEqual(classifyProject(files([["turbo.json", "{}"]])).type, "monorepo");
  assert.strictEqual(classifyProject(files([["pnpm-workspace.yaml", "packages:\n  - 'packages/*'"]])).type, "monorepo");
});

test("package.json#bin or a console entry point is a cli", () => {
  assert.strictEqual(classifyProject(files([["package.json", JSON.stringify({ bin: "./bin/x.js" })]])).type, "cli");
  assert.strictEqual(classifyProject(files([["pyproject.toml", "[project.scripts]\nfoo = 'pkg:main'\n# console_scripts"]])).type, "cli");
  assert.strictEqual(classifyProject(files([["src/__main__.py", "print(1)"]])).type, "cli");
});

test("a server framework dependency is an api", () => {
  assert.strictEqual(classifyProject(files([["package.json", JSON.stringify({ dependencies: { express: "4" } })]])).type, "api");
  assert.strictEqual(classifyProject(files([["requirements.txt", "fastapi==0.1\nuvicorn"]])).type, "api");
  assert.strictEqual(classifyProject(files([["manage.py", "#!/usr/bin/env python"]])).type, "api");
});

test("a UI framework dependency is a webapp", () => {
  assert.strictEqual(classifyProject(files([["package.json", JSON.stringify({ dependencies: { react: "18", "react-dom": "18" } })]])).type, "webapp");
  assert.strictEqual(classifyProject(files([["package.json", JSON.stringify({ dependencies: { next: "14" } })]])).type, "webapp");
});

test("a package.json with main/module/exports and not private is a library", () => {
  assert.strictEqual(classifyProject(files([["package.json", JSON.stringify({ main: "src/index.js" })]])).type, "library");
  assert.strictEqual(classifyProject(files([["package.json", JSON.stringify({ main: "src/index.js", private: true })]])).type, "unknown");
});

test("a setuptools project with find_packages() is a library", () => {
  assert.strictEqual(classifyProject(files([["setup.py", "from setuptools import setup, find_packages\nsetup(packages=find_packages())"]])).type, "library");
});

test("nothing decisive falls back to unknown with a low confidence and an explanatory signal", () => {
  const r = classifyProject(files([["notes.txt", "hello"]]));
  assert.strictEqual(r.type, "unknown");
  assert.ok(r.confidence < 0.5);
  assert.ok(r.signals.length);
});

test("priority order: monorepo > cli > api > webapp > library", () => {
  const f = files([["package.json", JSON.stringify({ workspaces: ["p/*"], bin: "x", dependencies: { express: "1", react: "18" }, main: "i.js" })]]);
  assert.strictEqual(classifyProject(f).type, "monorepo");
});
