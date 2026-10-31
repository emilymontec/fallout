// Markdown tuned for a Pull Request comment: a hidden marker (so a bot can update its own comment
// instead of posting a new one), compact tables, long sections folded in <details>, and a hard
// size cap because GitHub rejects comments over 65,536 characters.
import { toFindings } from "./findings.mjs";

export const MARKER = "<!-- fallout-report -->";
export const MAX_COMMENT = 60000;
const ICON = { HIGH: "🔴", MEDIUM: "🟠", LOW: "🟢", NONE: "⚪" };
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const where = (e) => (e.line ? `\`${e.file}:${e.line}\`` : `\`${e.file}\``);

export class GitHubFormatter {
  name = "github";
  ext = "github.md";
  format(r) {
    const o = [MARKER, "## 🔍 Fallout — blast radius", ""];
    if (r.skipped) return [...o, `Nothing to analyze: ${r.reasons[0]}.`].join("\n");
    const findings = toFindings(r);

    o.push(`**Verdict:** ${ICON[r.risk]} **${r.verdict}** · **Risk:** ${r.risk}`, `**Compared:** ${r.target.label} · ${r.counts.changedFiles} changed file(s) (${r.counts.code} source, ${r.counts.tests} test, ${r.counts.docs} doc)`, "", "### Why", ...r.reasons.map((x) => `- ${x}`), "");

    if (findings.length) {
      o.push("### Evidence", "", "| | Finding | Where |", "| --- | --- | --- |");
      for (const f of findings.slice(0, 15)) {
        const ws = f.evidence.length ? f.evidence.slice(0, 3).map(where).join("<br>") : f.file ? `\`${f.file}\`` : "—";
        o.push(`| ${ICON[f.severity]} | ${cell(f.title)} | ${ws} |`);
      }
      if (findings.length > 15) o.push("", `_+${findings.length - 15} more finding(s) in the full report._`);
      o.push("");
    }

    const radius = r.touched.filter((t) => t.consumers.length);
    if (radius.length) {
      o.push(`<details><summary>Blast radius (${radius.reduce((n, t) => n + t.consumers.length, 0)} dependent file(s))</summary>`, "");
      for (const t of radius) {
        o.push(`**\`${t.file}\`** — touched: ${t.symbols.map((s) => `\`${s}\``).join(", ")}`, "");
        for (const c of t.consumers.slice(0, 10)) o.push(`- \`${c.file}\`${c.isTest ? " (test)" : ""} uses ${c.symbols.map((s) => `\`${s}\``).join(", ")}${c.viaBarrels.length ? ` via ${c.viaBarrels.map((v) => `\`${v}\``).join(", ")}` : ""}`);
        if (t.consumers.length > 10) o.push(`- … and ${t.consumers.length - 10} more`);
        if (t.indirect.length) o.push(`- second-order: ${t.indirect.slice(0, 6).map((c) => `\`${c.file}\``).join(", ")}${t.indirect.length > 6 ? ", …" : ""}`);
        o.push("");
      }
      o.push("</details>", "");
    }

    o.push("<details><summary>Tests</summary>", "");
    o.push(r.coverage.uncoveredChanged.length ? r.coverage.uncoveredChanged.map((u) => `- No test reaches \`${u.file}\``).join("\n") : "- Every changed module is reached by at least one test.");
    if (r.tests.ran) o.push("", `Project tests (\`${r.tests.command}\`): ${r.tests.passed ? "✅ pass" : r.tests.timedOut ? "⏱ timeout" : "❌ fail"}`);
    o.push("", "</details>", "", "<sub>Heuristic static analysis (imports, names, literals): it finds candidates with evidence, it does not prove a break.</sub>");

    let text = o.join("\n");
    if (text.length > MAX_COMMENT) text = `${text.slice(0, MAX_COMMENT)}\n\n_…comment truncated; see the full report in \`.guardian/report.md\`._`;
    return text;
  }
}
