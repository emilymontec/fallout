#!/usr/bin/env node
import { readdirSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { Command } from "commander";
import { analyze } from "../src/core/analyze.mjs";
import { renderMarkdown, summaryLine, writeReports } from "../src/core/report.mjs";
import { installModes, buildPrompt } from "../src/core/modes.mjs";
import { isGitRepo, repoRoot } from "../src/core/git.mjs";
import { stamp } from "../src/utils/util.mjs";

const CLI = fileURLToPath(import.meta.url);
const HOME = path.resolve(path.dirname(CLI), "..");
const require = createRequire(import.meta.url);
const { version } = require("../package.json");

function copyToClipboard(text) {
  const c = process.platform === "win32" ? ["clip"] : process.platform === "darwin" ? ["pbcopy"] : ["xclip", "-selection", "clipboard"];
  const r = spawnSync(c[0], c.slice(1), { input: text });
  return !r.error && r.status === 0;
}

function findRepos(dir, depth) {
  const out = [];
  const walk = (d, lvl) => {
    if (existsSync(path.join(d, ".git"))) { out.push(d); return; }
    if (lvl >= depth) return;
    let entries = [];
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && !["node_modules", "vendor", "dist", "build", "__pycache__"].includes(e.name)) walk(path.join(d, e.name), lvl + 1);
  };
  walk(path.resolve(dir), 0);
  return out;
}

// opts comes straight from commander (kebab-case flags -> camelCase keys automatically).
function runOne(repoArg, opts, outDir) {
  const repo = path.resolve(repoArg || ".");
  if (!isGitRepo(repo)) throw new Error(`${repo} is not inside a git repository (run 'git init' and make a commit first)`);
  const root = repoRoot(repo);
  const toOpts = { base: opts.base, working: opts.working, last: opts.last ? parseInt(opts.last, 10) : undefined, runTests: opts.runTests, depth: opts.depth ? parseInt(opts.depth, 10) : 2 };
  const r = analyze(root, { ...toOpts, writeExclude: !outDir });
  const md = renderMarkdown(r);
  const files = writeReports(r, outDir ?? path.join(root, ".guardian"), md);
  return { r, md, files, root };
}

function fail(e) {
  console.error(`[guardian] ${e.message}`);
  process.exitCode = 1;
}

const program = new Command();
program
  .name("guardian")
  .description("blast-radius & architecture guardian for pull requests (built for IBM Bob)")
  .version(version, "-v, --version");

program
  .command("analyze")
  .description("Analyze one project. With no flags it decides by itself what to compare.")
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <branch>", "compare HEAD against this branch")
  .option("--working", "analyze uncommitted changes only")
  .option("--last <n>", "compare against HEAD~N")
  .option("--run-tests", "also run the project's own test suite")
  .option("--json", "print the full result as JSON instead of Markdown")
  .action((opts) => {
    try {
      const { r, md, files } = runOne(opts.repo, opts);
      console.log(opts.json ? JSON.stringify(r, (k, v) => (v instanceof Set ? [...v] : v), 2) : md);
      console.error(`\n[guardian] wrote ${files.md} and ${files.js}`);
    } catch (e) { fail(e); }
  });

program
  .command("scan")
  .description("Analyze every git project inside DIR and write one summary table.")
  .argument("<dir>", "folder that contains your projects")
  .option("--depth <n>", "how many levels deep to look for .git folders", "2")
  .option("--run-tests", "also run each project's own test suite")
  .action((dir, opts) => {
    try {
      const depth = parseInt(opts.depth, 10);
      const repos = findRepos(dir, depth);
      if (!repos.length) throw new Error(`no git projects found under ${dir} (depth ${depth})`);
      const out = path.join(HOME, "reports", `scan-${stamp()}`);
      mkdirSync(out, { recursive: true });
      const rows = [], failed = [];
      for (const repo of repos) {
        try {
          const name = path.basename(repo);
          const { r, files } = runOne(repo, opts, path.join(out, name));
          rows.push({ r, files });
          console.error(`[guardian] ${name}: ${r.risk}`);
        } catch (e) { failed.push(`${path.basename(repo)}: ${e.message}`); }
      }
      const order = { HIGH: 0, MEDIUM: 1, LOW: 2, NONE: 3 };
      rows.sort((a, b) => order[a.r.risk] - order[b.r.risk]);
      const md = ["# Guardian scan", "", `Folder: \`${path.resolve(dir)}\` · ${repos.length} project(s)`, "", "| Project | Risk | Compared | Files | Main reason |", "| --- | --- | --- | --- | --- |", ...rows.map((x) => summaryLine(x.r)), ""];
      if (failed.length) md.push("## Could not analyze", ...failed.map((f) => `- ${f}`), "");
      md.push("Detailed report per project: `<project>/report.md` in this folder.");
      writeFileSync(path.join(out, "summary.md"), md.join("\n"));
      console.log(md.join("\n"));
      console.error(`\n[guardian] summary: ${path.join(out, "summary.md")}`);
    } catch (e) { fail(e); }
  });

program
  .command("prompt")
  .description("Analyze + generate the ready-to-paste prompt for IBM Bob.")
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <branch>", "compare HEAD against this branch")
  .option("--working", "analyze uncommitted changes only")
  .option("--last <n>", "compare against HEAD~N")
  .option("--run-tests", "also run the project's own test suite")
  .option("--copy", "copy the prompt to the clipboard")
  .action((opts) => {
    try {
      const { r, root } = runOne(opts.repo, opts);
      if (r.skipped) throw new Error(`nothing to review: ${r.reasons[0]}`);
      const prompt = buildPrompt(r, CLI);
      writeFileSync(path.join(root, ".guardian", "bob-prompt.md"), prompt);
      console.log(prompt);
      console.error(`\n[guardian] saved ${path.join(root, ".guardian", "bob-prompt.md")}${opts.copy ? (copyToClipboard(prompt) ? " · copied to clipboard" : " · could not copy automatically") : ""}`);
      console.error(`[guardian] now open ${root} in IBM Bob, choose mode "PR Guardian" and paste the prompt.`);
    } catch (e) { fail(e); }
  });

program
  .command("install-modes")
  .description("Install the Bob modes (once, globally; or into one project).")
  .option("--project <dir>", "install into this project only, instead of globally")
  .action((opts) => {
    try {
      const res = installModes({ cli: CLI, project: opts.project ? path.resolve(opts.project) : null });
      console.log(`Installed ${res.slugs.length} Bob modes in ${res.file}${res.replaced.length ? ` (updated: ${res.replaced.join(", ")})` : ""}${res.backup ? `\nBackup of your previous file: ${res.backup}` : ""}\nRestart the Bob window if the modes do not appear.`);
    } catch (e) { fail(e); }
  });

program.parseAsync(process.argv);
