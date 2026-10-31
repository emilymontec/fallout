// Flattens the analysis result into one list of findings, each with concrete evidence (file:line).
// Every output format (JSON, HTML, GitHub) renders from this same list, so they never disagree.
const RANK = { HIGH: 2, MEDIUM: 1, LOW: 0 };
const ev = (h) => ({ file: h.file, line: h.line ?? null, ...(h.text ? { text: h.text } : {}), ...(h.kind ? { kind: h.kind } : {}) });

export function toFindings(r) {
  if (r.skipped) return [];
  const out = [];
  const add = (f) => out.push({ line: null, evidence: [], ...f });
  const b = r.breaking;

  for (const x of b.removedExports) {
    const used = x.confirmedUsages?.length > 0;
    add({
      type: "removed-export", severity: used || x.publicApi ? "HIGH" : "LOW", file: x.file,
      title: `Removed export \`${x.symbol}\` from \`${x.file}\`${x.deletedFile ? " (file deleted)" : ""}${!used && x.publicApi ? " — declared public API" : used ? "" : " — no usage found"}`,
      evidence: (x.confirmedUsages ?? []).map(ev),
    });
  }
  for (const x of b.signatureChanges) {
    const used = x.confirmedUsages?.length > 0;
    add({
      type: "signature-change", severity: used || x.publicApi ? "HIGH" : "LOW", file: x.file,
      title: `Signature of \`${x.symbol}\` changed: (${x.before}) → (${x.after})${!used && x.publicApi ? " — declared public API" : used ? "" : " — no callers found"}`,
      evidence: (x.confirmedUsages ?? []).map(ev),
    });
  }
  for (const x of b.removedFields) {
    add({
      type: "removed-field", severity: x.usages.length ? "HIGH" : "LOW", file: x.file,
      title: `Removed field \`${x.field}\` in \`${x.file}\`${x.usages.length ? " is still referenced" : " — no references found"}`,
      evidence: x.usages.map(ev),
    });
  }
  for (const x of b.removedRoutes) {
    add({
      type: "removed-route", severity: "HIGH", file: x.file,
      title: `Route ${x.method} \`${x.path}\` was removed or changed, but \`${x.specFile}\` still documents \`${x.specPath}\``,
      evidence: [{ file: x.specFile, line: null }],
    });
  }
  for (const s of r.stale) {
    const inCode = s.hits.some((h) => h.kind === "code" && h.inConsumer);
    const kinds = [...new Set(s.hits.map((h) => h.kind))].join(", ");
    add({
      type: "stale-reference", severity: inCode ? "HIGH" : "MEDIUM", file: s.hits[0].file, line: s.hits[0].line,
      title: `Value "${s.literal}" was removed by this change but is still referenced (${kinds})`,
      evidence: s.hits.slice(0, 6).map(ev),
    });
  }
  for (const t of r.touched) {
    if (t.status === "deleted" || !t.cascade || t.cascade.weightedScore < 2) continue;
    const levels = Object.entries(t.cascade.indirectByLevel).map(([lvl, n]) => `${n} at level ${lvl}`).join(", ");
    add({
      type: "cascading-impact", severity: "MEDIUM", file: t.file,
      title: `\`${t.file}\` has a wide cascade of indirect consumers (weighted score ${t.cascade.weightedScore}: ${t.cascade.direct} direct${levels ? `, ${levels}` : ""})`,
      evidence: t.consumers.slice(0, 6).map((c) => ({ file: c.file, line: null })),
    });
  }
  for (const x of r.spec.undocumentedRoutes) {
    add({ type: "undocumented-route", severity: "MEDIUM", file: x.file, title: `New route ${x.method} \`${x.path}\` is not in the OpenAPI spec`, evidence: [] });
  }
  if (r.env.undocumented.length) {
    add({
      type: "undocumented-env", severity: "MEDIUM", file: r.env.checkedAgainst[0] ?? null,
      title: `New environment variable(s) missing from ${r.env.checkedAgainst.map((f) => `\`${f}\``).join(", ")}: ${r.env.undocumented.map((v) => `\`${v}\``).join(", ")}`,
      evidence: [],
    });
  }
  for (const u of r.coverage.uncoveredChanged) {
    add({ type: "uncovered-change", severity: "MEDIUM", file: u.file, title: `No test reaches \`${u.file}\` (${u.symbols.map((s) => `\`${s}\``).join(", ")})`, evidence: [] });
  }
  if (r.tests.ran && !r.tests.passed) {
    add({ type: "tests-failed", severity: "HIGH", file: null, title: `The project's own test suite fails (\`${r.tests.command}\`)${r.tests.timedOut ? " — timed out" : ""}`, evidence: [] });
  }

  out.sort((a, b) => RANK[b.severity] - RANK[a.severity]);
  return out.map((f, i) => ({ id: `F${i + 1}`, ...f, file: f.evidence[0]?.file ?? f.file ?? null, line: f.evidence[0]?.line ?? f.line ?? null }));
}

export function severityCounts(findings) {
  const c = { high: 0, medium: 0, low: 0, total: findings.length };
  for (const f of findings) c[f.severity.toLowerCase()]++;
  return c;
}
