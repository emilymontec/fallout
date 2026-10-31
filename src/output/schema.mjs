// JSON Schema (draft-07 subset) for the JSON output, plus a tiny validator so the schema is
// enforced in tests without adding a dependency. Supported keywords: type, enum, required,
// properties, items. That is all the output schema needs.
const evidence = { type: "object", required: ["file", "line"], properties: { file: { type: "string" }, line: { type: ["integer", "null"] }, text: { type: "string" }, kind: { type: "string" } } };

export const RESULT_SCHEMA = {
  $schema: "http://json-schema.org/draft-07/schema#",
  title: "fallout analysis result",
  type: "object",
  required: ["schemaVersion", "tool", "project", "generatedAt", "verdict", "risk", "reasons", "summary", "findings"],
  properties: {
    schemaVersion: { type: "integer" },
    tool: { type: "object", required: ["name", "version"], properties: { name: { type: "string" }, version: { type: "string" } } },
    project: { type: "string" },
    generatedAt: { type: "string" },
    verdict: { enum: ["OK", "REVIEW", "BLOCK", "NOTHING TO ANALYZE"] },
    risk: { enum: ["HIGH", "MEDIUM", "LOW", "NONE"] },
    reasons: { type: "array", items: { type: "string" } },
    summary: { type: "object", required: ["high", "medium", "low", "total"], properties: { high: { type: "integer" }, medium: { type: "integer" }, low: { type: "integer" }, total: { type: "integer" } } },
    findings: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "type", "severity", "title", "file", "line", "evidence"],
        properties: {
          id: { type: "string" }, type: { type: "string" }, severity: { enum: ["HIGH", "MEDIUM", "LOW"] }, title: { type: "string" },
          file: { type: ["string", "null"] }, line: { type: ["integer", "null"] }, evidence: { type: "array", items: evidence },
        },
      },
    },
  },
};

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const typeOk = (v, t) => (t === "number" ? typeof v === "number" : typeOf(v) === t);

export function validate(value, schema = RESULT_SCHEMA, at = "$") {
  const errors = [];
  if (schema.type) {
    const types = [].concat(schema.type);
    if (!types.some((t) => typeOk(value, t))) return [`${at}: expected ${types.join(" | ")}, got ${typeOf(value)}`];
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: must be one of ${schema.enum.join(", ")} (got ${JSON.stringify(value)})`);
  if (schema.required && value && typeof value === "object") for (const k of schema.required) if (!(k in value)) errors.push(`${at}: missing required property "${k}"`);
  if (schema.properties && value && typeof value === "object" && !Array.isArray(value))
    for (const [k, sub] of Object.entries(schema.properties)) if (k in value) errors.push(...validate(value[k], sub, `${at}.${k}`));
  if (schema.items && Array.isArray(value)) value.forEach((v, i) => errors.push(...validate(v, schema.items, `${at}[${i}]`)));
  return errors;
}
