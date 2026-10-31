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
import { installModes, installAgentsMd, buildPrompt } from "../src/core/modes.mjs";
import { installHook, uninstallHook } from "../src/core/hook.mjs";
import { makeReader } from "../src/core/analyze.mjs";
import { listFiles } from "../src/core/git.mjs";
import { digestContext, renderContextMarkdown } from "../src/agents/context-digester.mjs";
import { resolveProvider, PROVIDERS } from "../src/agents/providers/resolve.mjs";
import { proposeTests } from "../src/agents/test-oracle.mjs";
import { verifyFix, VerifyError } from "../src/agents/fix-verifier.mjs";
import { recordEntry, loadHistory, computeInsights, clearHistory } from "../src/core/history.mjs";
import { DashboardFormatter } from "../src/output/dashboard.mjs";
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

// Runs the (optional, opt-in) Context Digester. Never throws: on any problem (no credentials, no
// network, a malformed AI response) it warns on stderr and falls back to the offline heuristic
// classification, the same way the pre-commit hook fails open rather than blocking the user.
async function maybeDigestContext(root, opts) {
  if (!opts.withAi) return null;
  let provider = null;
  try {
    provider = resolveProvider({ cli: { provider: opts.aiProvider, model: opts.aiModel, baseUrl: opts.aiBaseUrl } });
  } catch (e) {
    if (!opts.quiet) console.error(`[fallout] ${e.message}; continuing with the offline heuristic classification only.`);
  }
  return digestContext({ files: listFiles(root), read: makeReader(root), provider });
}

// opts comes straight from commander (kebab-case flags -> camelCase keys automatically).
async function runOne(repoArg, opts, outDir) {
  const repo = path.resolve(repoArg || ".");
  if (!isGitRepo(repo)) throw new Error(`${repo} is not inside a git repository (run 'git init' and make a commit first)`);
  const root = repoRoot(repo);
  if (opts.compare && opts.base) throw new Error("use either --compare or --base, not both (they mean the same)");
  const toOpts = { base: opts.compare ?? opts.base, working: opts.working, last: opts.last ? parseInt(opts.last, 10) : undefined, runTests: opts.runTests };
  // precedence: CLI flags > fallout.config.json > defaults (undefined = flag not given)
  const resolvedConfig = resolveConfig({ root, cli: { config: opts.config, ignorePatterns: opts.ignorePatterns, languages: opts.languages?.map((l) => l.toLowerCase()), blockingRisk: opts.blockingRisk, cascadeDepth: opts.cascadeDepth, projectType: opts.projectType, aiProvider: opts.aiProvider, aiModel: opts.aiModel, aiBaseUrl: opts.aiBaseUrl } });
  const context = await maybeDigestContext(root, opts);
  const formatter = OutputFactory.create(opts.output ?? (opts.json ? "json" : "text"));
  const r = analyze(root, { ...toOpts, resolvedConfig, context, writeExclude: !outDir });
  const md = renderMarkdown(r);
  const dir = outDir ?? path.join(root, ".guardian");
  const files = writeReports(r, dir, md);
  const body = formatter.format(r);
  if (!["md", "json"].includes(formatter.ext)) { files.extra = path.join(dir, `report.${formatter.ext}`); writeFileSync(files.extra, body); }
  if (opts.history !== false) { try { recordEntry(path.join(root, ".guardian"), r); } catch { /* history is best-effort: never fail the analysis over it */ } }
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
    }))
    .option("--cascade-depth <n>", "how many hops of indirect consumers to trace and weigh (1-8)", (v) => parseInt(v, 10))
    .addOption(new Option("--project-type <type>", "override the detected project type (library, api, cli, webapp, monorepo, unknown)").choices(["library", "api", "cli", "webapp", "monorepo", "unknown"]));
}

// Flags for the optional Context Digester step (Phase 6): --with-ai, --ai-provider, --ai-model, --ai-base-url.
function withAiOptions(cmd) {
  return cmd
    .option("--with-ai", "use an AI provider for this command's optional AI step (opt-in, may call a network API)")
    .addOption(new Option("--ai-provider <name>", "AI provider: claude (needs $ANTHROPIC_API_KEY), ollama (local, no key), or none").choices(PROVIDERS))
    .option("--ai-model <name>", "model name for the chosen provider")
    .option("--ai-base-url <url>", "override the provider's API URL");
}

const program = new Command();
program
  .name("fallout")
  .description("blast-radius & architecture guardian for pull requests — hands off to any AI coding agent (IBM Bob included: see `prompt --agent bob` / `install-modes --target bob`)")
  .version(version, "-v, --version");

const analyzeCmd = withConfigOptions(program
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
  .option("--quiet", "print only the report (no status lines on stderr)")
  .option("--no-history", "do not record this run in .guardian/history.json"));
withAiOptions(analyzeCmd)
  .action(async (opts) => {
    try {
      const { r, body, files } = await runOne(opts.repo, opts);
      console.log(body);
      if (opts.exitCode && r.verdict === "BLOCK") process.exitCode = 2;
      if (!opts.quiet) console.error(`\n[fallout] wrote ${files.md} and ${files.js}${files.extra ? ` and ${files.extra}` : ""}`);
    } catch (e) { fail(e); }
  });

const scanCmd = withConfigOptions(program
  .command("scan")
  .description("Analyze every git project inside DIR and write one summary table.")
  .argument("<dir>", "folder that contains your projects")
  .option("--depth <n>", "how many levels deep to look for .git folders", "2")
  .option("--run-tests", "also run each project's own test suite"));
withAiOptions(scanCmd)
  .action(async (dir, opts) => {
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
          const { r, files } = await runOne(repo, { ...opts, depth: undefined }, path.join(out, name));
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

const promptCmd = withConfigOptions(program
  .command("prompt")
  .description("Analyze + generate a ready-to-paste hand-off prompt for an AI coding agent (any agent by default; --agent bob for IBM Bob's exact wording and branch convention).")
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <branch>", "compare HEAD against this branch")
  .option("--working", "analyze uncommitted changes only")
  .option("--last <n>", "compare against HEAD~N")
  .option("--run-tests", "also run the project's own test suite")
  .option("--copy", "copy the prompt to the clipboard")
  .addOption(new Option("--agent <agent>", "tailor the prompt's wording and suggested branch name").choices(["generic", "bob"]).default("generic")));
withAiOptions(promptCmd)
  .action(async (opts) => {
    try {
      const { r, root } = await runOne(opts.repo, opts);
      if (r.skipped) throw new Error(`nothing to review: ${r.reasons[0]}`);
      const prompt = buildPrompt(r, CLI, { agent: opts.agent });
      const promptFile = path.join(root, ".guardian", opts.agent === "bob" ? "bob-prompt.md" : "prompt.md");
      writeFileSync(promptFile, prompt);
      console.log(prompt);
      console.error(`\n[fallout] saved ${promptFile}${opts.copy ? (copyToClipboard(prompt) ? " · copied to clipboard" : " · could not copy automatically") : ""}`);
      console.error(opts.agent === "bob" ? `[fallout] now open ${root} in IBM Bob, choose mode "PR Guardian" and paste the prompt.` : `[fallout] paste the prompt into your AI coding agent (Claude Code, Cursor, Copilot, Aider, ...). Use --agent bob for IBM Bob's custom modes instead.`);
    } catch (e) { fail(e); }
  });

program
  .command("install-modes")
  .description("Install instructions for an AI coding agent to use alongside fallout: IBM Bob's custom modes (default), or a generic AGENTS.md section any agent can read (--target agents-md).")
  .option("--project <dir>", "install into this project only, instead of globally (required, and the only option, for --target agents-md)")
  .addOption(new Option("--target <target>", "which agent config to install").choices(["bob", "agents-md"]).default("bob"))
  .action((opts) => {
    try {
      if (opts.target === "agents-md") {
        if (!opts.project) throw new Error("--target agents-md needs --project <dir> (AGENTS.md is always project-local, there is no global equivalent)");
        // No git requirement here, same as the Bob target: AGENTS.md is just a file in a folder.
        const res = installAgentsMd({ cli: CLI, project: path.resolve(opts.project) });
        console.log(`${res.updated ? "Updated" : "Added"} the fallout section of ${res.file}${res.backup ? `\nBackup of your previous file: ${res.backup}` : ""}\nAny agent that reads AGENTS.md (Claude Code, Cursor, Copilot, Aider, Codex CLI, ...) will pick it up automatically.`);
        return;
      }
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

const contextCmd = program
  .command("context")
  .description("Run only the Context Digester: classify the project type (library / api / cli / webapp / monorepo). By default this is the offline heuristic only; --with-ai enriches it with an AI provider.")
  .option("--repo <dir>", "path to the project", ".")
  .addOption(new Option("--output <format>", "text (default) or json").choices(["text", "json"]));
withAiOptions(contextCmd)
  .action(async (opts) => {
    try {
      const root = repoRoot(path.resolve(opts.repo));
      if (!opts.withAi) console.error("[fallout] note: --with-ai was not given, so this is the offline heuristic classification only (no network call).");
      const ctx = await maybeDigestContext(root, { ...opts, withAi: true, quiet: opts.output === "json" });
      const dir = path.join(root, ".guardian");
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "context.json"), JSON.stringify(ctx, null, 2));
      const md = renderContextMarkdown(ctx);
      writeFileSync(path.join(dir, "context.md"), md);
      console.log(opts.output === "json" ? JSON.stringify(ctx, null, 2) : md);
      if (!opts.output || opts.output === "text") console.error(`\n[fallout] wrote ${path.join(dir, "context.md")} and context.json`);
    } catch (e) { fail(e); }
  });

withAiOptions(program
  .command("generate-tests")
  .description("Propose tests for exactly what this change left uncovered (Test Oracle). Without --with-ai, writes a ready prompt per file; with it, writes real test code from the detected framework and style."))
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <branch>", "compare HEAD against this branch")
  .option("--working", "analyze uncommitted changes only")
  .option("--last <n>", "compare against HEAD~N")
  .option("--limit <n>", "how many uncovered files to process (AI calls cost time/money)", (v) => parseInt(v, 10), 5)
  .option("--apply", "write the generated test files at their real location (never overwrites an existing file)")
  .action(async (opts) => {
    try {
      const root = repoRoot(path.resolve(opts.repo));
      const toOpts = { base: opts.base, working: opts.working, last: opts.last ? parseInt(opts.last, 10) : undefined };
      const r = analyze(root, { ...toOpts, writeExclude: false });
      if (r.skipped) throw new Error(`nothing to review: ${r.reasons[0]}`);
      const targets = r.coverage.uncoveredChanged;
      if (!targets.length) { console.log("Every changed module is already reached by a test — nothing to propose."); return; }
      let provider = null;
      if (opts.withAi) {
        try { provider = resolveProvider({ cli: { provider: opts.aiProvider, model: opts.aiModel, baseUrl: opts.aiBaseUrl } }); }
        catch (e) { console.error(`[fallout] ${e.message}; writing prompts instead of generated code.`); }
      }
      const digest = await proposeTests({ files: listFiles(root), read: makeReader(root), targets, provider, limit: opts.limit });
      const dir = path.join(root, ".guardian", "suggested-tests");
      mkdirSync(dir, { recursive: true });
      console.log(`Framework detected: ${digest.framework.framework} (${digest.framework.signal})${digest.example ? `\nStyle reference: ${digest.example}` : ""}\n`);
      for (const res of digest.results) {
        if (res.code) {
          const applyTarget = path.join(root, res.testPath);
          if (opts.apply && !existsSync(applyTarget)) {
            mkdirSync(path.dirname(applyTarget), { recursive: true });
            writeFileSync(applyTarget, res.code);
            console.log(`✓ wrote ${res.testPath} (for ${res.sourceFile})`);
          } else {
            const suggested = path.join(dir, res.testPath.split("/").join("__"));
            writeFileSync(suggested, res.code);
            console.log(`${opts.apply ? `✗ ${res.testPath} already exists, left untouched — see` : "→ suggested:"} ${path.relative(root, suggested)} (for ${res.sourceFile})`);
          }
        } else {
          const promptFile = path.join(dir, `${res.testPath.split("/").join("__")}.prompt.md`);
          writeFileSync(promptFile, res.prompt);
          console.log(`→ prompt only (${res.note}): ${path.relative(root, promptFile)} (for ${res.sourceFile})`);
        }
      }
      if (digest.skipped.length) console.log(`\n(skipped, over --limit ${opts.limit}: ${digest.skipped.join(", ")})`);
    } catch (e) { fail(e); }
  });

program
  .command("verify-fix")
  .description("Apply a proposed patch in an isolated git worktree, run the project's tests, and re-run fallout to confirm the fix does not leave a new BLOCK behind. Never touches your current checkout.")
  .requiredOption("--patch <file>", "unified diff to verify (git diff / git format-patch style)")
  .option("--repo <dir>", "path to the project", ".")
  .option("--base <ref>", "what to re-analyze the patched worktree against (default: the commit the patch was built on)")
  .option("--skip-tests", "do not run the project's own test suite, only the static analysis")
  .option("--timeout <seconds>", "test run timeout", (v) => parseInt(v, 10), 180)
  .option("--keep", "keep the temporary worktree on disk for inspection instead of removing it")
  .addOption(new Option("--output <format>", "text (default) or json").choices(["text", "json"]))
  .action(async (opts) => {
    try {
      const r = await verifyFix({ repoInput: path.resolve(opts.repo), patchFile: path.resolve(opts.patch), base: opts.base, runTests: !opts.skipTests, testTimeout: opts.timeout, keep: opts.keep });
      if (opts.output === "json") console.log(JSON.stringify(r, null, 2));
      else {
        console.log(`${r.ok ? "✓ VERIFIED" : "✗ NOT VERIFIED"} — ${path.basename(r.patch)} against ${r.base}`);
        console.log(r.tests.ran ? `Tests (${r.tests.command}): ${r.tests.passed ? "PASS" : r.tests.timedOut ? "TIMEOUT" : "FAIL"}` : `Tests: not run (${r.tests.note})`);
        console.log(`Re-analysis: ${r.analysis.skipped ? "nothing to analyze" : `${r.analysis.verdict} (${r.analysis.risk})`}`);
        if (!r.analysis.skipped) for (const x of r.analysis.reasons) console.log(`  - ${x}`);
        if (r.worktree) console.log(`\nWorktree kept at: ${r.worktree}\n  Remove it with: git -C ${path.resolve(opts.repo)} worktree remove ${r.worktree} --force`);
      }
      if (!r.ok) process.exitCode = 1;
    } catch (e) {
      if (e instanceof VerifyError) { console.error(`[fallout] ${e.message}`); process.exitCode = 1; }
      else fail(e);
    }
  });

program
  .command("history")
  .description("Show past analyses recorded in .guardian/history.json and the patterns found across them (Fase 10).")
  .option("--repo <dir>", "path to the project", ".")
  .option("--window <n>", "how many of the most recent runs to summarize", (v) => parseInt(v, 10), 30)
  .option("--clear", "erase the recorded history for this project")
  .addOption(new Option("--output <format>", "text (default) or json").choices(["text", "json"]))
  .action((opts) => {
    try {
      const root = repoRoot(path.resolve(opts.repo));
      const dir = path.join(root, ".guardian");
      if (opts.clear) { clearHistory(dir); console.log("History cleared."); return; }
      const entries = loadHistory(dir);
      const insights = computeInsights(entries, { window: opts.window });
      if (opts.output === "json") { console.log(JSON.stringify({ entries, insights }, null, 2)); return; }
      if (!entries.length) { console.log("No history yet \u2014 run `fallout analyze` a few times first (or without --no-history)."); return; }
      console.log(`${insights.total} run(s) recorded, summarizing the last ${insights.window}.`);
      console.log(`Verdicts: OK ${insights.verdicts.OK} \u00b7 REVIEW ${insights.verdicts.REVIEW} \u00b7 BLOCK ${insights.verdicts.BLOCK}`);
      if (insights.currentStreak) console.log(`Current streak: ${insights.currentStreak.length}x ${insights.currentStreak.verdict}`);
      if (insights.topReasons.length) { console.log("\nMost common reasons:"); for (const r of insights.topReasons) console.log(`  - ${r.category}: ${r.count}/${insights.window} (${r.pct}%)`); }
      if (insights.topFiles.length) { console.log("\nRepeat offenders:"); for (const f of insights.topFiles) console.log(`  - ${f.file}: flagged ${f.count}x (${f.blocks} BLOCK, ${f.reviews} REVIEW)`); }
      console.log("\nRecent runs:");
      for (const e of entries.slice(-10).reverse()) console.log(`  ${e.at}  ${e.verdict.padEnd(6)} ${e.risk.padEnd(6)} ${e.target}`);
    } catch (e) { fail(e); }
  });

program
  .command("dashboard")
  .description("Render .guardian/dashboard.html: verdict trend, repeat-offender files and recurring reasons over past runs (Fase 11, built on the Fase 2 HtmlFormatter).")
  .option("--repo <dir>", "path to the project", ".")
  .option("--window <n>", "how many of the most recent runs to summarize", (v) => parseInt(v, 10), 30)
  .option("--open", "print the file:// URL on stdout (does not open a browser itself)")
  .action((opts) => {
    try {
      const root = repoRoot(path.resolve(opts.repo));
      const dir = path.join(root, ".guardian");
      const entries = loadHistory(dir);
      const html = new DashboardFormatter({ version, window: opts.window }).format({ project: path.basename(root), entries });
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, "dashboard.html");
      writeFileSync(file, html);
      console.log(entries.length ? `Dashboard written: ${file}` : `Dashboard written: ${file} (no history yet — it will fill in as you keep running \`fallout analyze\`)`);
      if (opts.open) console.log(`file://${file}`);
    } catch (e) { fail(e); }
  });

program.parseAsync(process.argv);
