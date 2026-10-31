// All the logic that does NOT need the `vscode` module lives here, so it can be unit-tested with
// plain `node --test` — no VS Code host required. extension.js is a thin layer that wires this to
// vscode's actual UI APIs (status bar, tree view, commands), and is the one part of this extension
// that could not be run or verified in a sandbox without a real VS Code instance.
"use strict";

// Prefers a fallout the user configured explicitly; otherwise a fallout on PATH (installed globally
// or via `npm link`); otherwise falls back to `npx fallout` so a project with it as a devDependency
// still works without a global install.
function resolveCliCommand({ cliPath, hasLocalBin } = {}) {
  if (cliPath) return { command: cliPath, args: [] };
  if (hasLocalBin) return { command: "fallout", args: [] };
  return { command: "npx", args: ["--yes", "fallout"] };
}

// execFile: Node's child_process.execFile (or a fake, in tests), injected so this stays testable
// without actually spawning a process. Returns the parsed `fallout analyze --json` result.
function runAnalyze({ cwd, compare, cliPath, hasLocalBin, execFile }) {
  const { command, args } = resolveCliCommand({ cliPath, hasLocalBin });
  const fullArgs = [...args, "analyze", "--json", "--quiet", ...(compare ? ["--compare", compare] : [])];
  return new Promise((resolve, reject) => {
    execFile(command, fullArgs, { cwd, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      // fallout's own exit code is always 0 for analyze unless --exit-code is passed (it isn't,
      // here), so a non-null `err` means the CLI itself could not be run at all (not found, etc).
      if (err && !stdout) return reject(new Error(stderr?.trim() || err.message));
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error(`fallout did not return valid JSON:\n${(stderr || stdout).slice(0, 500)}`)); }
    });
  });
}

const ICON = { OK: "check", REVIEW: "warning", BLOCK: "error", "NOTHING TO ANALYZE": "circle-slash" };
const COLOR = { OK: "charts.green", REVIEW: "charts.orange", BLOCK: "charts.red", "NOTHING TO ANALYZE": undefined };

// Plain data for the status bar item; extension.js turns `icon` into a vscode codicon reference and
// `color` into a vscode.ThemeColor.
function statusBarInfo(result) {
  if (!result || result.skipped) return { text: `$(circle-slash) fallout`, tooltip: "Nothing to analyze — no base to compare against yet.", color: undefined };
  const icon = ICON[result.verdict] ?? "question";
  return {
    text: `$(${icon}) fallout: ${result.verdict}`,
    tooltip: [`Risk: ${result.risk}`, ...result.reasons.map((r) => `- ${r}`)].join("\n"),
    color: COLOR[result.verdict],
  };
}

// Converts an AnalysisResult into a plain tree, independent of vscode.TreeItem: one root per touched
// file, children are its direct consumers (and a leaf noting indirect/cascading reach). extension.js's
// TreeDataProvider wraps each node in a vscode.TreeItem and points "command" at opening file:line.
function buildTreeItems(result) {
  if (!result || result.skipped || !result.touched?.length) return [];
  return result.touched.map((t) => ({
    label: t.file,
    description: t.symbols.join(", "),
    file: t.file,
    line: null,
    contextValue: "touchedFile",
    children: [
      ...t.consumers.map((c) => ({ label: c.file, description: c.isTest ? "test" : c.symbols.join(", "), file: c.file, line: null, contextValue: "consumer", children: [] })),
      ...(t.cascade && t.cascade.weightedScore >= 2 ? [{ label: `cascading impact (weighted ${t.cascade.weightedScore})`, description: "", file: null, line: null, contextValue: "cascade", children: [] }] : []),
    ],
  }));
}

// A flat list for a Quick Pick ("fallout: Show findings"), one entry per reason, with jump-to-evidence
// data when the finding has it.
function buildFindingsQuickPickItems(result) {
  if (!result || result.skipped) return [];
  return (result.findings ?? []).map((f) => ({ label: `${f.severity}: ${f.title}`, description: f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "", file: f.file, line: f.line }));
}

module.exports = { resolveCliCommand, runAnalyze, statusBarInfo, buildTreeItems, buildFindingsQuickPickItems };
