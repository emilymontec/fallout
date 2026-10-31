# fallout for VS Code (Fase 13)

Runs [fallout](../README.md) from inside VS Code: a status bar verdict, a "Blast radius" tree view, and
quick actions — instead of switching to a terminal for `fallout analyze`.

## What it does

- **Status bar item** showing the last verdict (`$(check) fallout: OK`, `$(warning) fallout: REVIEW`,
  `$(error) fallout: BLOCK`); click it to re-run. Hover for the reasons.
- **"Blast radius" view** (its own icon in the Activity Bar): one entry per touched file, its direct
  consumers as children, and a "cascading impact" leaf when `touched[].cascade.weightedScore` is high
  (Fase 7) — click any file to open it.
- **Commands** (`Ctrl/Cmd+Shift+P`): `fallout: Analyze changes`, `fallout: Show findings` (a quick pick
  over `result.findings`, jumps to the file), `fallout: Open dashboard` (opens `.guardian/dashboard.html`
  if `fallout dashboard` has been run — Fase 11).
- **Settings**: `fallout.cliPath` (explicit path to `bin/guardian.mjs` or a `fallout` binary),
  `fallout.compare` (same as `--compare`), `fallout.analyzeOnSave`.

## How it's built

`src/falloutRunner.js` has no VS Code dependency at all — it just runs the CLI (`fallout analyze --json
--quiet`, via an injected `execFile`) and turns the result into plain data (status bar text, a tree, a
findings list). `src/extension.js` is the thin layer that turns that plain data into real
`vscode.StatusBarItem` / `vscode.TreeView` / `vscode.QuickPick` calls.

That split is deliberate: `falloutRunner.js` is unit-tested with plain `node --test` (`test/`), the same
way the rest of this project is tested, no VS Code host needed:
```bash
cd vscode-extension && npm test
```
`extension.js` itself calls the real `vscode` module, which only exists inside a running VS Code
extension host — **it could not be run or verified in the sandbox this extension was built in.** It was
written to the documented VS Code extension API (commands, `TreeDataProvider`, `StatusBarItem`,
`workspace.getConfiguration`) but has not been loaded into an actual VS Code window yet. Treat it as a
reviewed-but-unverified starting point, and please open an issue if something in it doesn't actually work
once you load it with `F5` (Run Extension) from this folder.

## Try it (once verified)
```bash
cd vscode-extension
npm install    # @types/vscode, @vscode/vsce (dev-only; not committed as a lockfile dependency of fallout itself)
```
Then open this folder in VS Code and press `F5` to launch an Extension Development Host with it loaded.
