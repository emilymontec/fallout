// Phase 6 agent: reads the project's own documentation (README, ARCHITECTURE, CONTRIBUTING, ADRs) and
// classifies the project (library / api / cli / webapp / monorepo) so the deterministic engine can
// adapt — see analyze.mjs's `projectType`. The heuristic classifier (classify.mjs) always runs and
// needs no network; an AI provider is strictly optional and only refines that guess. If the provider
// is unavailable or returns something unusable, the heuristic result is returned unchanged.
import { classifyProject, PROJECT_TYPES } from "./classify.mjs";

const DOC_RE = /(^|\/)(README[^/]*|ARCHITECTURE[^/]*|CONTRIBUTING[^/]*)$/i;
const ADR_RE = /(^|\/)(adr|adrs|decisions|architecture|docs)\/.*\.(md|mdx)$/i;

export function gatherDocs(files, read, cap = 6000) {
  const picked = files.filter((f) => DOC_RE.test(f) || ADR_RE.test(f)).slice(0, 10);
  let text = "";
  const used = [];
  for (const f of picked) {
    const t = read(f);
    if (!t) continue;
    const slice = t.slice(0, 1500);
    if (text.length + slice.length > cap) break;
    text += `\n\n## ${f}\n${slice}`;
    used.push(f);
  }
  return { text: text.trim(), files: used };
}

export const SYSTEM_PROMPT = [
  "You classify a software project from excerpts of its own documentation.",
  `Respond with STRICT JSON only — no prose, no markdown code fences. Schema:`,
  `{"type": one of ${JSON.stringify(PROJECT_TYPES)}, "confidence": number 0..1, "conventions": [short strings], "constraints": [short strings]}`,
  '"conventions" are coding/testing conventions worth following. "constraints" are things a change must not break (public contracts, invariants). At most 6 items each.',
].join(" ");

function parseJsonLoose(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("the model did not return JSON");
  return JSON.parse(m[0]);
}

function validateDigest(obj) {
  const errors = [];
  if (!obj || typeof obj !== "object") return ["response is not an object"];
  if (!PROJECT_TYPES.includes(obj.type)) errors.push(`"type" must be one of ${PROJECT_TYPES.join(", ")}`);
  if (typeof obj.confidence !== "number" || obj.confidence < 0 || obj.confidence > 1) errors.push('"confidence" must be a number between 0 and 1');
  for (const k of ["conventions", "constraints"]) if (obj[k] !== undefined && !(Array.isArray(obj[k]) && obj[k].every((x) => typeof x === "string"))) errors.push(`"${k}" must be an array of strings`);
  return errors;
}

// provider: an object with async complete({system, prompt, maxTokens}) -> string, or null/undefined
// to skip the AI step entirely and return the heuristic result as-is.
export async function digestContext({ files, read, provider }) {
  const heuristic = classifyProject({ files, read });
  const base = { type: heuristic.type, confidence: heuristic.confidence, signals: heuristic.signals, conventions: [], constraints: [], source: "heuristic", docsRead: [] };
  if (!provider) return base;

  const docs = gatherDocs(files, read);
  if (!docs.text) return { ...base, note: "no README / ARCHITECTURE / CONTRIBUTING docs found to send to the model" };

  try {
    const raw = await provider.complete({
      system: SYSTEM_PROMPT,
      prompt: `Heuristic guess from package metadata (not to be trusted blindly): ${heuristic.type} (confidence ${heuristic.confidence}, because: ${heuristic.signals.join("; ")}).\n\nDocumentation excerpts:\n${docs.text}`,
      maxTokens: 600,
    });
    const parsed = parseJsonLoose(raw);
    const errors = validateDigest(parsed);
    if (errors.length) throw new Error(`the model's response does not match the expected schema: ${errors.join("; ")}`);
    return { type: parsed.type, confidence: parsed.confidence, signals: heuristic.signals, conventions: (parsed.conventions ?? []).slice(0, 6), constraints: (parsed.constraints ?? []).slice(0, 6), source: "ai", provider: provider.name, docsRead: docs.files };
  } catch (e) {
    return { ...base, docsRead: docs.files, note: `AI refinement unavailable, using the heuristic classification instead: ${e.message}` };
  }
}

export function renderContextMarkdown(ctx) {
  const o = [`# Project context`, "", `**Type:** \`${ctx.type}\` (confidence ${ctx.confidence}, source: ${ctx.source}${ctx.provider ? ` / ${ctx.provider}` : ""})`, ""];
  if (ctx.signals?.length) o.push("**Why:**", ...ctx.signals.map((s) => `- ${s}`), "");
  if (ctx.conventions?.length) o.push("**Conventions:**", ...ctx.conventions.map((s) => `- ${s}`), "");
  if (ctx.constraints?.length) o.push("**Constraints:**", ...ctx.constraints.map((s) => `- ${s}`), "");
  if (ctx.docsRead?.length) o.push(`**Read:** ${ctx.docsRead.map((f) => `\`${f}\``).join(", ")}`, "");
  if (ctx.note) o.push(`> ${ctx.note}`, "");
  return o.join("\n");
}
