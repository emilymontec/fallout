// Hand-off to whichever AI coding agent the person uses. Two independent paths:
//  - Bob-specific: a custom_modes.yaml in Bob's own schema (buildModes/installModes) — optional,
//    for people who specifically use IBM Bob and want its native subagent/mode support.
//  - Agent-agnostic: a plain AGENTS.md section (buildAgentsMd/installAgentsMd) that any coding
//    agent reading that file can follow (Claude Code, Cursor, Copilot, Aider, Codex CLI, ...).
// buildPrompt() (the output of `fallout prompt`) defaults to agent-neutral wording and only switches
// to Bob-specific phrasing (its exact subagent names, its branch-naming convention) when asked for it
// with `agent: "bob"` — neither path is required for the other to work.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseDocument } from "yaml";

const RX = {
  guardian: "^\\.guardian/.*",
  docs: "(^|/)(docs?|documentation)/|(^|/)README[^/]*$|\\.mdx?$|(openapi|swagger)[^/]*\\.(ya?ml|json)$|(^|/)\\.env\\.(example|sample|template)$",
  tests: "(^|/)(tests?|__tests__)/|\\.(test|spec)\\.[cm]?[jt]sx?$|(^|/)test_[^/]*\\.py$|_test\\.py$",
};
for (const v of Object.values(RX)) new RegExp(v); // fail fast on a bad pattern

const q = (p) => `"${p}"`;

export function buildModes(cli) {
  const analyze = `node ${q(cli)} analyze --repo . --json`;
  return [
    {
      slug: "pr-guardian",
      name: "🛡️ PR Guardian (Orchestrator)",
      description: "Reviews the current changes like a committee: blast radius, API/doc drift and tests, then one verdict.",
      roleDefinition: "You lead an autonomous PR review committee. You never review only the diff: you delegate to specialist subagents in parallel, collect their evidence, and publish one verdict with proposed fixes.",
      whenToUse: "Use when the user asks to review a branch, PR or uncommitted changes for impact on the rest of the system.",
      customInstructions: [
        `1. If .guardian/report.json is missing or older than the latest change, run: ${analyze}`,
        "2. Read the architecture and decision docs listed in the report (docsToRead) before anything else.",
        "3. Ask to spawn THREE subagents in parallel, one message, each with a self-contained brief: blast-radius-analyst, api-docs-guardian, test-synthesizer.",
        "4. Wait for all three. If they disagree, run the command that settles it and say who was right.",
        "5. Write .guardian/pr-review-<branch>.md: verdict (BLOCK / REVIEW / OK), blast radius, drift, tests, proposed fix, open decisions for a human.",
        "6. Fixes: prefer a backward-compatible change. Docs and tests go on a NEW branch bob/guardian-fix/<branch>; never push to the author's branch. Production code goes only as .guardian/suggested-fix.patch for a human to apply. If the change contradicts an accepted architecture decision (ADR), draft a superseding ADR instead of editing the old one.",
        "7. Re-run the project's tests and the analyzer on the fix branch. Say 'fixed' only if they pass.",
        "Every finding needs evidence (file:line or command output). Never claim you prevented an outage; say what would have failed before merge. Report measured time, not estimates.",
        "If subagents are not available in this Bob version, run the three analyses one after another in this same task.",
      ].join("\n"),
      groups: ["read", "execute", "todo", "subagent", "mode", ["edit", { fileRegex: RX.guardian, description: "Guardian reports and suggested patches only" }]],
    },
    {
      slug: "blast-radius-analyst",
      name: "💥 Blast Radius Analyst",
      description: "Finds every consumer, doc, config and decision affected by a change. Read-only.",
      roleDefinition: "You are a systems architect. Given a change, you find everything else that depends on what changed: importers, callers, docs, metrics, alerts, configuration and architecture decisions. You read and run analysis commands but never modify files.",
      whenToUse: "Delegated by pr-guardian to compute the impact of a change.",
      customInstructions: `Start from .guardian/report.json (or run: ${analyze}). Verify the top findings by opening the cited file:line. Then read the architecture docs and reason about dependencies a static tool cannot see (runtime config, dashboards, other repos, contracts). Return: affected components, evidence, confidence.`,
      groups: ["read", "execute"],
    },
    {
      slug: "api-docs-guardian",
      name: "📘 API & Docs Guardian",
      description: "Detects drift between code and OpenAPI/docs/config and fixes the documents.",
      roleDefinition: "You keep OpenAPI specs, READMEs, architecture docs and env-var docs truthful. You compare the implementation against its documented contract and fix the documents, never the code.",
      whenToUse: "Delegated by pr-guardian to check documentation and contract drift.",
      customInstructions: `Use the 'stale', 'spec' and 'env' sections of .guardian/report.json (or run: ${analyze}). Prefer additive spec changes. If the change contradicts an accepted ADR, draft a new superseding ADR rather than editing the accepted one. Return the exact files and lines you changed.`,
      groups: ["read", "execute", ["edit", { fileRegex: RX.docs, description: "Docs, specs and env examples only" }]],
    },
    {
      slug: "test-synthesizer",
      name: "🧪 Test Synthesizer",
      description: "Writes and runs the missing tests for the changed behaviour and its consumers.",
      roleDefinition: "You write focused tests using the project's existing test framework and style, cover the changed behaviour and the contract with each affected consumer, run them, and report which fail before and after the fix.",
      whenToUse: "Delegated by pr-guardian to cover changed code and consumer contracts with tests.",
      customInstructions: "Read the 'coverage' and 'touched' sections of .guardian/report.json. Add tests next to the existing ones, following their conventions. Include at least one contract test per affected consumer. Run the project's test command and report the result.",
      groups: ["read", "execute", ["edit", { fileRegex: RX.tests, description: "Test files only" }]],
    },
  ];
}

// Merge into an existing custom_modes.yaml, keeping the user's own modes and comments.
export function installModes({ cli, project }) {
  const file = project ? path.join(project, ".bob", "custom_modes.yaml") : path.join(homedir(), ".bob", "settings", "custom_modes.yaml");
  mkdirSync(path.dirname(file), { recursive: true });
  let backup = null;
  let doc;
  if (existsSync(file)) {
    backup = `${file}.bak-${Date.now()}`;
    copyFileSync(file, backup);
    doc = parseDocument(readFileSync(file, "utf8"));
  } else doc = parseDocument("customModes: []\n");
  if (!doc.get("customModes")) doc.set("customModes", doc.createNode([]));
  const list = doc.get("customModes");
  // Project-local install: Bob runs shell commands with the project root as the working
  // directory, so a relative path (portable after a clone, on any OS) is correct here.
  // Only a global (home-directory) install needs the absolute path, since the tool then
  // lives outside whichever project Bob happens to be working in.
  const cliForModes = project ? path.relative(project, cli).split(path.sep).join("/") : cli;
  const mine = buildModes(cliForModes);
  const replaced = [];
  for (const mode of mine) {
    const idx = list.items.findIndex((it) => it?.get?.("slug") === mode.slug);
    const node = doc.createNode(mode);
    if (idx >= 0) { list.items[idx] = node; replaced.push(mode.slug); } else list.items.push(node);
  }
  writeFileSync(file, String(doc));
  return { file, backup, slugs: mine.map((m) => m.slug), replaced };
}

// AGENTS.md (https://agents.md) is an emerging convention — a plain markdown file, no special
// schema — that several coding agents already read on their own (Claude Code, Cursor, Codex CLI,
// Aider, Copilot Workspace...). This is the agent-agnostic alternative to Bob's custom_modes.yaml:
// the exact same four roles, described in prose instead of a tool-specific YAML structure.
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
// file — whatever else the project's own AGENTS.md says — untouched, the same merge philosophy
// installModes() uses for custom_modes.yaml. AGENTS.md is always project-local; there is no
// global/home-directory equivalent of Bob's per-user install.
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

export function buildPrompt(r, cli, { agent = "generic" } = {}) {
  const slug = (r.target.current || "changes").replace(/[^\w.-]+/g, "-");
  const docs = r.docsToRead?.length ? r.docsToRead.map((d) => `- ${d}`).join("\n") : "- (no architecture docs found: infer the architecture from the folder structure)";
  const ext = r.touched.flatMap((t) => t.consumers.filter((c) => c.external));
  const ctx = r.context;
  const ctxLine = r.projectType
    ? `- Project type: ${r.projectType}${ctx ? ` (${ctx.source}${ctx.provider ? ` / ${ctx.provider}` : ""}, confidence ${ctx.confidence})` : " (set explicitly)"}.${ctx?.constraints?.length ? ` Constraints to respect: ${ctx.constraints.join("; ")}.` : ""}${ctx?.conventions?.length ? ` Conventions: ${ctx.conventions.join("; ")}.` : ""}`
    : "- Project type: not detected (run `fallout context --with-ai` for a classified summary).";
  const cascade = r.touched.filter((t) => t.cascade?.weightedScore >= 2);
  const isBob = agent === "bob";
  const branch = isBob ? `bob/guardian-fix/${slug}` : `fallout/fix/${slug}`;
  const spawnStep = isBob
    ? "2. Spawn three subagents in parallel (I will approve): blast-radius-analyst, api-docs-guardian, test-synthesizer."
    : "2. Work this as three roles — blast-radius analyst (read-only), API/docs guardian (docs and specs only), test synthesizer (tests only). Run them as parallel sub-tasks if your tool supports it (ask for approval first); otherwise do the three one after another in this same session.";
  const fallbackLine = isBob
    ? "If subagents are not available in this version of Bob, do the three analyses one after another in this task."
    : "Full role descriptions (what each may read or edit): see the \"fallout\" section of AGENTS.md if `fallout install-modes --target agents-md` was run, or docs/agents.md in the fallout repo.";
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
    spawnStep,
    `3. Write your verdict to .guardian/pr-review-${slug}.md (BLOCK / REVIEW / OK, evidence for every finding).`,
    `4. Propose a backward-compatible fix: docs and tests committed on branch ${branch}; production code only as .guardian/suggested-fix.patch (verify it first with \`fallout verify-fix --patch <file>\` before saying it's fixed — it applies in an isolated git worktree, so your branch is never touched).`,
    "5. Re-run the tests and the analyzer on the fix branch before saying it is fixed.",
    "",
    fallbackLine,
  ].join("\n");
}
