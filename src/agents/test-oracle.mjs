// Phase 8 agent: proposes tests for exactly the change fallout found uncovered — never a generic
// template. Framework and style are detected from the project itself (no config needed); an AI
// provider is optional and only step that writes actual test code (it is the one part of this that
// genuinely needs judgment). Without a provider, `buildTestPrompt` still produces a ready prompt the
// person can paste into any assistant, the same pattern as modes.mjs's `buildPrompt` for Bob.
import path from "node:path";
import { tryJson } from "../utils/util.mjs";
import { isTestFile, langOf } from "../core/lang.mjs";

export const FRAMEWORKS = ["node:test", "jest", "vitest", "mocha", "pytest", "unittest", "unknown"];

// Deterministic, offline: no AI needed to know which test runner a project already uses.
export function detectTestFramework({ files, read }) {
  const pkg = files.includes("package.json") ? tryJson(read, "package.json") : null;
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies } : {};
  const jsTests = files.filter((f) => isTestFile(f) && langOf(f) === "js");
  const pyTests = files.filter((f) => isTestFile(f) && langOf(f) === "py");

  if (jsTests.length) {
    const sample = jsTests.slice(0, 20).map(read).join("\n");
    if (/from\s+["']node:test["']|require\(["']node:test["']\)/.test(sample)) return { lang: "js", framework: "node:test", signal: "existing tests import node:test" };
    if (/from\s+["']vitest["']/.test(sample) || "vitest" in deps) return { lang: "js", framework: "vitest", signal: "vitest found" };
    if (/\bdescribe\(|\bit\(|\btest\(/.test(sample) && "jest" in deps) return { lang: "js", framework: "jest", signal: "existing describe/it/test style + jest dependency" };
    if ("mocha" in deps) return { lang: "js", framework: "mocha", signal: "mocha dependency" };
  }
  if ("jest" in deps) return { lang: "js", framework: "jest", signal: "jest dependency" };
  if ("vitest" in deps) return { lang: "js", framework: "vitest", signal: "vitest dependency" };
  if ("mocha" in deps) return { lang: "js", framework: "mocha", signal: "mocha dependency" };

  if (pyTests.length) {
    const sample = pyTests.slice(0, 20).map(read).join("\n");
    if (/^\s*import\s+unittest\b/m.test(sample) || /\bclass\s+\w+\(unittest\.TestCase\)/.test(sample)) return { lang: "py", framework: "unittest", signal: "existing tests use unittest.TestCase" };
    return { lang: "py", framework: "pytest", signal: "existing test_*.py files, no unittest.TestCase found" };
  }
  if (files.includes("pytest.ini") || files.includes("conftest.py") || /\bpytest\b/.test(read("pyproject.toml") ?? "")) return { lang: "py", framework: "pytest", signal: "pytest.ini / conftest.py / pyproject.toml" };

  if (pkg || files.some((f) => langOf(f) === "js")) return { lang: "js", framework: "node:test", signal: pkg ? "package.json present, no test dependency found (node:test needs none)" : "JS/TS source files present, no manifest or test dependency found" };
  return { lang: "py", framework: "pytest", signal: "no manifest found; defaulting to pytest for a Python-looking project" };
}

// An existing test file to show the model the project's own naming/assertion/setup conventions.
export function findExampleTest(files, read, lang) {
  const f = files.find((x) => isTestFile(x) && langOf(x) === lang);
  return f ? { file: f, content: read(f).slice(0, 3000) } : null;
}

// Where a new test for `sourceFile` should live, inferred from how existing tests are named —
// never guessed from a fixed template, so it fits whatever layout the project already has.
export function inferTestPath(sourceFile, files, lang) {
  const base = path.basename(sourceFile).replace(/\.(m|c)?[jt]sx?$|\.py$/, "");
  const dir = path.dirname(sourceFile);
  const existing = files.filter((f) => isTestFile(f) && langOf(f) === lang);
  if (lang === "py") {
    if (existing.some((f) => /(^|\/)tests\//.test(f))) return path.join("tests", `test_${base}.py`).split(path.sep).join("/");
    return path.join(dir, `test_${base}.py`).split(path.sep).join("/");
  }
  const ext = path.extname(sourceFile).replace(".", "") || "js";
  if (existing.some((f) => /(^|\/)(tests?|__tests__)\//.test(f))) {
    const root = existing.find((f) => /(^|\/)tests?\//.test(f))?.split("/")[0] ?? "tests";
    return path.join(root, `${base}.test.${ext}`).split(path.sep).join("/");
  }
  if (existing.some((f) => /(^|\/)__tests__\//.test(f))) return path.join(dir, "__tests__", `${base}.test.${ext}`).split(path.sep).join("/");
  return path.join(dir, `${base}.test.${ext}`).split(path.sep).join("/");
}

export function buildTestPrompt({ sourceFile, symbols, sourceCode, framework, example }) {
  const system = [
    `You write tests for a ${framework.lang === "py" ? "Python" : "JavaScript/TypeScript"} project using ${framework.framework}.`,
    "Respond with ONLY the test file's source code — no prose, no explanation, no markdown code fences.",
    "Cover the given symbols' real behaviour (happy path + at least one edge case each). Do not test things unrelated to them. Follow the style of the example test file if one is given (imports, assertion style, naming).",
  ].join(" ");
  const prompt = [
    `File under test: ${sourceFile}`,
    `Symbols to cover: ${symbols.join(", ")}`,
    "", "Current source:", "```", sourceCode.slice(0, 4000), "```",
    example ? `\nExample of this project's existing test style (${example.file}):\n\`\`\`\n${example.content}\n\`\`\`` : "\n(No existing test file found to copy the style from — use idiomatic conventions for this framework.)",
  ].join("\n");
  return { system, prompt };
}

function stripFences(text) {
  const m = text.match(/```[\w-]*\n([\s\S]*?)```/);
  return (m ? m[1] : text).trim() + "\n";
}

// targets: [{ file, symbols }] — typically r.coverage.uncoveredChanged from analyze(). Caps how many
// files get a (possibly paid) AI call; the rest still get a ready prompt.
export async function proposeTests({ files, read, targets, provider, limit = 5 }) {
  const framework = detectTestFramework({ files, read });
  const example = findExampleTest(files, read, framework.lang);
  const results = [];
  for (const t of targets.slice(0, limit)) {
    const sourceCode = read(t.file);
    const testPath = inferTestPath(t.file, files, framework.lang);
    const { system, prompt } = buildTestPrompt({ sourceFile: t.file, symbols: t.symbols, sourceCode, framework, example });
    if (!provider) { results.push({ sourceFile: t.file, testPath, code: null, prompt, note: "no AI provider: paste this prompt into any assistant, or re-run with --with-ai" }); continue; }
    try {
      const raw = await provider.complete({ system, prompt, maxTokens: 1500 });
      results.push({ sourceFile: t.file, testPath, code: stripFences(raw), prompt: null });
    } catch (e) {
      results.push({ sourceFile: t.file, testPath, code: null, prompt, note: `AI generation failed (${e.message}); here is the prompt to run manually` });
    }
  }
  return { framework, example: example?.file ?? null, skipped: targets.slice(limit).map((t) => t.file), results };
}
