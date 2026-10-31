// VS Code glue: everything here calls the `vscode` module, which only exists inside a running VS Code
// extension host — it cannot be imported or executed in a plain Node process, so none of this file is
// unit-tested directly (see ../test/falloutRunner.test.js for what IS tested). Keep this file thin:
// every piece of actual logic belongs in falloutRunner.js instead.
"use strict";
const vscode = require("vscode");
const { execFile } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { runAnalyze, statusBarInfo, buildTreeItems, buildFindingsQuickPickItems } = require("./falloutRunner");

class BlastRadiusProvider {
  constructor() { this._onDidChangeTreeData = new vscode.EventEmitter(); this.onDidChangeTreeData = this._onDidChangeTreeData.event; this.items = []; }
  refresh(items) { this.items = items; this._onDidChangeTreeData.fire(); }
  getChildren(node) {
    const list = node ? node.children : this.items;
    return list.map((n) => toTreeItem(n));
  }
  getTreeItem(item) { return item; }
}

function toTreeItem(node) {
  const collapsible = node.children.length ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None;
  const item = new vscode.TreeItem(node.label, collapsible);
  item.description = node.description;
  item.contextValue = node.contextValue;
  item.children = node.children; // carried along so getChildren can read it back
  if (node.file) {
    item.command = { command: "vscode.open", title: "Open", arguments: [vscode.Uri.file(path.join(workspaceRoot(), node.file))] };
    item.iconPath = new vscode.ThemeIcon(node.contextValue === "cascade" ? "warning" : "file");
  }
  return item;
}

function workspaceRoot() {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error("fallout needs an open folder (no workspace folder found)");
  return folder.uri.fsPath;
}

function hasLocalBin(cwd) {
  try { return existsSync(path.join(cwd, "node_modules", ".bin", "fallout")); } catch { return false; }
}

async function analyzeAndRefresh({ statusBar, treeProvider, output }) {
  const cwd = workspaceRoot();
  const cfg = vscode.workspace.getConfiguration("fallout");
  statusBar.text = "$(sync~spin) fallout: analyzing…";
  statusBar.show();
  try {
    const result = await runAnalyze({ cwd, compare: cfg.get("compare") || undefined, cliPath: cfg.get("cliPath") || undefined, hasLocalBin: hasLocalBin(cwd), execFile });
    const info = statusBarInfo(result);
    statusBar.text = info.text;
    statusBar.tooltip = info.tooltip;
    statusBar.color = info.color ? new vscode.ThemeColor(info.color) : undefined;
    treeProvider.refresh(buildTreeItems(result));
    treeProvider.lastResult = result;
    if (!result.skipped && result.verdict === "BLOCK") {
      const choice = await vscode.window.showWarningMessage(`fallout: BLOCK — ${result.reasons[0]}`, "Show findings");
      if (choice === "Show findings") vscode.commands.executeCommand("fallout.showFindings");
    }
    return result;
  } catch (e) {
    statusBar.text = "$(error) fallout: error";
    statusBar.tooltip = e.message;
    output.appendLine(`[fallout] ${e.message}`);
    output.show(true);
    return null;
  }
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "fallout.analyze";
  context.subscriptions.push(statusBar);

  const output = vscode.window.createOutputChannel("fallout");
  context.subscriptions.push(output);

  const treeProvider = new BlastRadiusProvider();
  const tree = vscode.window.createTreeView("fallout.blastRadius", { treeDataProvider: treeProvider });
  context.subscriptions.push(tree);

  const run = () => analyzeAndRefresh({ statusBar, treeProvider, output });

  context.subscriptions.push(
    vscode.commands.registerCommand("fallout.analyze", run),
    vscode.commands.registerCommand("fallout.refreshTree", run),
    vscode.commands.registerCommand("fallout.showFindings", async () => {
      const items = buildFindingsQuickPickItems(treeProvider.lastResult);
      if (!items.length) { vscode.window.showInformationMessage("fallout: no findings (run fallout: Analyze changes first)."); return; }
      const picked = await vscode.window.showQuickPick(items, { placeHolder: "fallout findings", matchOnDescription: true });
      if (picked?.file) vscode.commands.executeCommand("vscode.open", vscode.Uri.file(path.join(workspaceRoot(), picked.file)));
    }),
    vscode.commands.registerCommand("fallout.openDashboard", () => {
      const file = path.join(workspaceRoot(), ".guardian", "dashboard.html");
      if (!existsSync(file)) { vscode.window.showInformationMessage("fallout: no dashboard yet — run `fallout dashboard` in a terminal first."); return; }
      vscode.commands.executeCommand("vscode.open", vscode.Uri.file(file));
    }),
  );

  if (vscode.workspace.getConfiguration("fallout").get("analyzeOnSave")) {
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(() => run()));
  }

  run(); // initial status bar population on activation
}

function deactivate() {}

module.exports = { activate, deactivate };
