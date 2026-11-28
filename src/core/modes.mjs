// Hand-off to whichever AI coding agent the person uses — generic by design, no agent named or
// special-cased. A plain AGENTS.md section (buildAgentsMd/installAgentsMd) that any coding agent
// reading that file can follow, and buildPrompt() (the output of `fallout prompt`), which always
// uses the same agent-neutral wording.
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";

const q = (p) => `"${p}"`;

// AGENTS.md (https://agents.md) is an emerging convention — a plain markdown file, no special
// schema — that several coding agents already read on their own (Claude Code, Cursor, Codex CLI,
// Aider, Copilot Workspace, ...). It describes the same four roles in prose.
const AGENTS_MD_MARKER_START = "<!-- fallout:agents-md:start -->";
const AGENTS_MD_MARKER_END = "<!-- fallout:agents-md:end -->";

export function buildAgentsMd(cli) {
  const analyze = `node ${q(cli)} analyze --repo . --json`;
  return [
    AGENTS_MD_MARKER_START,
    "## fallout: blast-radius review",
    "",
    "Before reviewing any change for its impact on the rest of the system, run fallout's deterministic",
    `analysis (skip if \`.guardian/report.json\` is already current): \`${analyze}\`.`,
    "Read the architecture/decision docs it lists under `docsToRead` before anything else.",
    "",
    "Work this as four roles. If you can run sub-tasks in parallel, spawn one per role (ask for",
    "approval first); otherwise do them one after another in this same session:",
    "",
    "1. **Blast-radius analyst** (read-only): start from `.guardian/report.json`. Verify its top",
    "   findings by opening the cited `file:line`. Reason about dependencies a static tool can't see",
    "   (runtime config, dashboards, other repos, contracts). Never modifies files.",
    "2. **API & docs guardian**: use the `stale`, `spec` and `env` sections of the report. Fix only",
    "   docs, OpenAPI/API specs and env-var examples — never production code. Prefer additive spec",
    "   changes; if a change contradicts an accepted ADR, draft a new superseding ADR instead of",
    "   editing the old one.",
    "3. **Test synthesizer**: use the `coverage` and `touched` sections. Add tests next to the",
    "   existing ones, following their conventions; at least one contract test per affected consumer.",
    "   Edits only test files.",
    "4. **Orchestrator** (you, afterward): collect the three findings into one verdict (BLOCK / REVIEW",
    "   / OK) with evidence for each, written to `.guardian/pr-review-<branch>.md`.",
    "",
    "Fixes: prefer a backward-compatible change. Commit docs and test fixes on a new branch,",
    "`fallout/fix/<branch>` — never push to the author's branch. Propose production-code fixes only as",
    "`.guardian/suggested-fix.patch` for a human to apply (verify it first: `fallout verify-fix --patch",
    "<file>`, Fase 9 — it applies the patch in an isolated git worktree and re-runs the tests and the",
    "analyzer without touching your branch). Say \"fixed\" only after they pass.",
    "",
    "Every finding needs evidence (`file:line` or command output). Report what would have failed",
    "before merge, not a guess at impact; report measured time, not an estimate.",
    AGENTS_MD_MARKER_END,
  ].join("\n");
}

// Writes (or updates) the fallout section of AGENTS.md at the project root, leaving the rest of the
// file — whatever else the project's own AGENTS.md says — untouched, merging in place rather than
// overwriting it. AGENTS.md is always project-local.
export function installAgentsMd({ cli, project }) {
  const file = path.join(project, "AGENTS.md");
  const cliForAgents = path.relative(project, cli).split(path.sep).join("/");
  const section = buildAgentsMd(cliForAgents);
  if (!existsSync(file)) { writeFileSync(file, `${section}\n`); return { file, backup: null, updated: false }; }

  const backup = `${file}.bak-${Date.now()}`;
  copyFileSync(file, backup);
  const current = readFileSync(file, "utf8");
  const start = current.indexOf(AGENTS_MD_MARKER_START);
  const end = current.indexOf(AGENTS_MD_MARKER_END);
  let next;
  if (start !== -1 && end !== -1) next = `${current.slice(0, start)}${section}${current.slice(end + AGENTS_MD_MARKER_END.length)}`;
  else next = `${current.replace(/\n*$/, "\n\n")}${section}\n`;
  writeFileSync(file, next);
  return { file, backup, updated: start !== -1 };
}

export function buildPrompt(r, cli) {
  const slug = (r.target.current || "changes").replace(/[^\w.-]+/g, "-");
  const docs = r.docsToRead?.length ? r.docsToRead.map((d) => `- ${d}`).join("\n") : "- (no architecture docs found: infer the architecture from the folder structure)";
  const ext = r.touched.flatMap((t) => t.consumers.filter((c) => c.external));
  const ctx = r.context;
  const ctxLine = r.projectType
    ? `- Project type: ${r.projectType}${ctx ? ` (${ctx.source}${ctx.provider ? ` / ${ctx.provider}` : ""}, confidence ${ctx.confidence})` : " (set explicitly)"}.${ctx?.constraints?.length ? ` Constraints to respect: ${ctx.constraints.join("; ")}.` : ""}${ctx?.conventions?.length ? ` Conventions: ${ctx.conventions.join("; ")}.` : ""}`
    : "- Project type: not detected (run `fallout context --with-ai` for a classified summary).";
  const cascade = r.touched.filter((t) => t.cascade?.weightedScore >= 2);
  const branch = `fallout/fix/${slug}`;
  return [
    `Review the current changes of this project as if they were a pull request (${r.target.label}).`,
    "",
    "A deterministic analysis already ran. Do not redo it; verify its top findings and go beyond it.",
    `- Risk: ${r.risk} (${r.verdict}). Reasons: ${r.reasons.join("; ")}.`,
    `- ${r.touched.length} file(s) with touched exports, ${ext.length} external consumer file(s), ${r.stale.length} stale value(s), ${r.coverage.uncoveredChanged.length} uncovered changed module(s).`,
    ctxLine,
    ...(cascade.length ? [`- Cascading impact beyond direct consumers: ${cascade.map((t) => `\`${t.file}\` (weighted ${t.cascade.weightedScore})`).join(", ")}.`] : []),
    "- Full evidence: .guardian/report.md and .guardian/report.json" + (ctx ? " · project context: .guardian/context.md" : ""),
    `- Re-run any time: node ${q(cli)} analyze --repo . --json`,
    "",
    "Steps:",
    "1. Read these architecture / decision / API docs first:",
    docs,
    "2. Work this as three roles — blast-radius analyst (read-only), API/docs guardian (docs and specs only), test synthesizer (tests only). Run them as parallel sub-tasks if your tool supports it (ask for approval first); otherwise do the three one after another in this same session.",
    `3. Write your verdict to .guardian/pr-review-${slug}.md (BLOCK / REVIEW / OK, evidence for every finding).`,
    `4. Propose a backward-compatible fix: docs and tests committed on branch ${branch}; production code only as .guardian/suggested-fix.patch (verify it first with \`fallout verify-fix --patch <file>\` before saying it's fixed — it applies in an isolated git worktree, so your branch is never touched).`,
    "5. Re-run the tests and the analyzer on the fix branch before saying it is fixed.",
    "",
    "Full role descriptions (what each may read or edit): see the \"fallout\" section of AGENTS.md if `fallout install-modes` was run, or docs/agents.md in the fallout repo.",
  ].join("\n");
}
