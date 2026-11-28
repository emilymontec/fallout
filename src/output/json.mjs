// Machine-readable output. Backward compatible with the raw analysis result that AGENTS.md's roles read
// (breaking, stale, spec, env, coverage, docsToRead...), plus a stable envelope: schemaVersion,
// tool, summary and a flat `findings` list. The contract is in schema.mjs.
import { toFindings, severityCounts } from "./findings.mjs";

export const SCHEMA_VERSION = 1;
export const jsonReplacer = (k, v) => (v instanceof Set ? [...v] : v);

export class JsonFormatter {
  name = "json";
  ext = "json";
  constructor(ctx = {}) { this.version = ctx.version ?? "0.0.0"; }
  build(r) {
    const findings = toFindings(r);
    return { schemaVersion: SCHEMA_VERSION, tool: { name: "fallout", version: this.version }, ...r, summary: severityCounts(findings), findings };
  }
  format(r) { return JSON.stringify(this.build(r), jsonReplacer, 2); }
}
