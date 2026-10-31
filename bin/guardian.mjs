#!/usr/bin/env node
import { readdirSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { Command, Option, InvalidArgumentError } from "commander";
import { analyze } from "../src/core/analyze.mjs";
import { renderMarkdown, summaryLine, writeReports } from "../src/core/report.mjs";
import { resolveConfig, ConfigError } from "../src/core/config.mjs";
import { OutputFactory } from "../src/output/index.mjs";
import { installModes, buildPrompt } from "../src/core/modes.mjs";
import { installHook, uninstallHook } from "../src/core/hook.mjs";
import { upsertComment, prNumberFromEvent, GitHubError } from "../src/ci/pr-comment.mjs";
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
  if (opts.compare && opts.base) throw new Error("use either --compare or --base, not both (they mean the same)");
  const toOpts = { base: opts.compare ?? opts.base, working: opts.working, last: opts.last ? parseInt(opts.last, 10) : undefined, runTests: opts.runTests, depth: opts.depth ? parseInt(opts.depth, 10) : 2 };
  // precedence: CLI flags > fallout.config.json > defaults (undefined = flag not given)
  const resolvedConfig = resolveConfig({ root, cli: { config: opts.config, ignorePatterns: opts.ignorePatterns, languages: opts.languages?.map((l) => l.toLowerCase()), blockingRisk: opts.blockingRisk } });
  const formatter = OutputFactory.create(opts.output ?? (opts.json ? "json" : "text"));
  const r = analyze(root, { ...toOpts, resolvedConfig, writeExclude: !outDir });
  const md = renderMarkdown(r);
  const dir = outDir ?? path.join(root, ".guardian");
  const files = writeReports(r, dir, md);
  const body = formatter.format(r);
  if (!["md", "json"].includes(formatter.ext)) { files.extra = path.join(dir, `report.${formatter.ext}`); writeFileSync(files.extra, body); }
  return { r, md, body, files, root };
}

function fail(e) {
  console.error(`[fallout] ${e instanceof ConfigError ? "configuration error: " : ""}${e.message}`);
  process.exitCode = 1;
}

const parseList = (v) => v.split(",").map((x) => x.trim()).filter(Boolean);

// Flags shared by every analysis command. They override fallout.config.json.
function withConfigOptions(cmd) {
  return cmd
    .option("--config <file>", "use this config file instead of <repo>/fallout.config.json")
    .option("--no-config", "ignore fallout.config.json")
    .option("--ignore-patterns <list>", "comma-separated globs to skip (replaces the config value)", parseList)
    .option("--languages <list>", "comma-separated: javascript,typescript,python (replaces the config value)", parseList)
    .addOption(new Option("--blocking-risk <level>", "risk level that turns the verdict into BLOCK: medium | high | none").argParser((v) => {
      if (!["MEDIUM", "HIGH", "NONE"].includes(v.toUpperCase())) throw new InvalidArgumentError("use medium, high or none");
      return v.toUpperCase();
    }));
}

const program = new Command();
program
  .name("fallout")
  .description("blast-radius & architecture guardian for pull requests (built for IBM Bob)")
  .version(version, "-v, --version");

withConfigOptions(program
  .command("analyze")
  .description("Analyze one project. With no flags it decides by itself what to compare.")
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <branch>", "compare HEAD against this branch")
  .option("--compare <branch>", "explicit branch comparison (same as --base); falls back to origin/<branch>; ideal for CI")
  .option("--working", "analyze uncommitted changes only")
  .option("--last <n>", "compare against HEAD~N")
  .option("--run-tests", "also run the project's own test suite")
  .option("--exit-code", "exit with code 2 when the verdict is BLOCK (1 is reserved for errors)")
  .addOption(new Option("--output <format>", "output format on stdout (text = markdown)").choices(OutputFactory.formats))
  .option("--json", "shortcut for --output json")
  .option("--quiet", "print only the report (no status lines on stderr)"))
  .action((opts) => {
    try {
      const { r, body, files } = runOne(opts.repo, opts);
      console.log(body);
      if (opts.exitCode && r.verdict === "BLOCK") process.exitCode = 2;
      if (!opts.quiet) console.error(`\n[fallout] wrote ${files.md} and ${files.js}${files.extra ? ` and ${files.extra}` : ""}`);
    } catch (e) { fail(e); }
  });

withConfigOptions(program
  .command("scan")
  .description("Analyze every git project inside DIR and write one summary table.")
  .argument("<dir>", "folder that contains your projects")
  .option("--depth <n>", "how many levels deep to look for .git folders", "2")
  .option("--run-tests", "also run each project's own test suite"))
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
          const { r, files } = runOne(repo, { ...opts, depth: undefined }, path.join(out, name));
          rows.push({ r, files });
          console.error(`[fallout] ${name}: ${r.risk}`);
        } catch (e) { failed.push(`${path.basename(repo)}: ${e.message}`); }
      }
      const order = { HIGH: 0, MEDIUM: 1, LOW: 2, NONE: 3 };
      rows.sort((a, b) => order[a.r.risk] - order[b.r.risk]);
      const md = ["# Guardian scan", "", `Folder: \`${path.resolve(dir)}\` · ${repos.length} project(s)`, "", "| Project | Risk | Compared | Files | Main reason |", "| --- | --- | --- | --- | --- |", ...rows.map((x) => summaryLine(x.r)), ""];
      if (failed.length) md.push("## Could not analyze", ...failed.map((f) => `- ${f}`), "");
      md.push("Detailed report per project: `<project>/report.md` in this folder.");
      writeFileSync(path.join(out, "summary.md"), md.join("\n"));
      console.log(md.join("\n"));
      console.error(`\n[fallout] summary: ${path.join(out, "summary.md")}`);
    } catch (e) { fail(e); }
  });

withConfigOptions(program
  .command("prompt")
  .description("Analyze + generate the ready-to-paste prompt for IBM Bob.")
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <branch>", "compare HEAD against this branch")
  .option("--working", "analyze uncommitted changes only")
  .option("--last <n>", "compare against HEAD~N")
  .option("--run-tests", "also run the project's own test suite")
  .option("--copy", "copy the prompt to the clipboard"))
  .action((opts) => {
    try {
      const { r, root } = runOne(opts.repo, opts);
      if (r.skipped) throw new Error(`nothing to review: ${r.reasons[0]}`);
      const prompt = buildPrompt(r, CLI);
      writeFileSync(path.join(root, ".guardian", "bob-prompt.md"), prompt);
      console.log(prompt);
      console.error(`\n[fallout] saved ${path.join(root, ".guardian", "bob-prompt.md")}${opts.copy ? (copyToClipboard(prompt) ? " · copied to clipboard" : " · could not copy automatically") : ""}`);
      console.error(`[fallout] now open ${root} in IBM Bob, choose mode "PR Guardian" and paste the prompt.`);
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

program
  .command("install-hook")
  .description("Install a git pre-commit hook that blocks the commit when the verdict is BLOCK.")
  .option("--repo <dir>", "path to the project", ".")
  .option("--force", "replace a pre-commit hook that fallout did not create (a backup is kept)")
  .option("--uninstall", "remove the fallout hook (restores the backup if there is one)")
  .action((opts) => {
    try {
      const repo = path.resolve(opts.repo);
      if (!isGitRepo(repo)) throw new Error(`${repo} is not inside a git repository`);
      const root = repoRoot(repo);
      if (opts.uninstall) {
        const r = uninstallHook(root);
        console.log(r.removed ? `Removed ${r.file}${r.restored ? " and restored your previous hook" : ""}` : `Nothing removed: ${r.reason}`);
        return;
      }
      const r = installHook(root, { cli: CLI, force: opts.force });
      console.log(`Pre-commit hook ${r.action}: ${r.file}${r.backup ? `\nYour previous hook was kept as ${r.backup}` : ""}\nIt blocks commits whose verdict is BLOCK. Skip once with: FALLOUT_SKIP=1 git commit (or git commit --no-verify).`);
    } catch (e) { fail(e); }
  });

program
  .command("pr-comment")
  .description("Post the report (from --file or stdin) as a Pull Request comment, updating the previous fallout comment.")
  .option("--file <path>", "report to post (default: read stdin)")
  .option("--pr <n>", "pull request number (default: from the GitHub Actions event)")
  .option("--repo <owner/name>", "repository (default: $GITHUB_REPOSITORY)")
  .option("--strict", "exit 1 when the comment cannot be posted (default: warn and exit 0, e.g. fork PRs have a read-only token)")
  .action(async (opts) => {
    try {
      const body = opts.file ? readFileSync(opts.file, "utf8") : readFileSync(0, "utf8");
      const pr = opts.pr ? parseInt(opts.pr, 10) : prNumberFromEvent(process.env.GITHUB_EVENT_PATH);
      if (!pr) { console.error("[fallout] not a pull request event: nothing to comment on"); return; }
      const res = await upsertComment({ apiUrl: process.env.GITHUB_API_URL, token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN, repo: opts.repo ?? process.env.GITHUB_REPOSITORY, pr, body });
      console.error(`[fallout] comment ${res.action}${res.url ? `: ${res.url}` : ""}`);
    } catch (e) {
      if (e instanceof GitHubError && !opts.strict) console.error(`[fallout] warning: could not post the PR comment (${e.message}). The report is still in the job summary.`);
      else fail(e);
    }
  });

program.parseAsync(process.argv);
