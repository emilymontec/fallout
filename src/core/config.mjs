// Project configuration (Phase 3): fallout.config.json, validated by hand (no dependencies).
// Precedence, highest first:  CLI flags  >  fallout.config.json  >  built-in defaults.
// Arrays are REPLACED by the higher layer, never merged, so a flag always means exactly what it says.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const CONFIG_FILE = "fallout.config.json";
export const LANGUAGES = ["javascript", "typescript", "python"];
export const BLOCKING_LEVELS = ["MEDIUM", "HIGH", "NONE"]; // NONE = never BLOCK, the worst verdict is REVIEW
export const PROJECT_TYPES = ["library", "api", "cli", "webapp", "monorepo", "unknown"];
export const AI_PROVIDERS = ["claude", "ollama", "none"];

export const DEFAULTS = Object.freeze({
  ignorePatterns: [],
  languages: [...LANGUAGES],
  blockingRisk: "HIGH",
  customRules: { apiFiles: [], coreFiles: [] },
  cascadeDepth: 3,
  projectType: null,
  ai: { provider: null, model: null, baseUrl: null },
});

export class ConfigError extends Error {
  constructor(message, errors = []) {
    super(message);
    this.name = "ConfigError";
    this.errors = errors;
  }
}

const isStringArray = (v) => Array.isArray(v) && v.every((x) => typeof x === "string" && x.trim() !== "");
const plain = (v) => v && typeof v === "object" && !Array.isArray(v);

// Returns a list of human-readable problems; an empty list means the object is valid.
export function validateConfig(obj, where = CONFIG_FILE) {
  const errors = [];
  if (!plain(obj)) return [`${where}: the top level must be a JSON object`];
  const allowed = ["$schema", "ignorePatterns", "languages", "blockingRisk", "customRules", "cascadeDepth", "projectType", "ai"];
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) errors.push(`${where}: unknown key "${k}" (allowed: ${allowed.filter((a) => a !== "$schema").join(", ")})`);
  if ("ignorePatterns" in obj && !isStringArray(obj.ignorePatterns)) errors.push(`${where}: "ignorePatterns" must be an array of non-empty strings`);
  if ("languages" in obj) {
    if (!isStringArray(obj.languages) || !obj.languages.length) errors.push(`${where}: "languages" must be a non-empty array of: ${LANGUAGES.join(", ")}`);
    else for (const l of obj.languages) if (!LANGUAGES.includes(l)) errors.push(`${where}: unknown language "${l}" (allowed: ${LANGUAGES.join(", ")})`);
  }
  if ("blockingRisk" in obj && !BLOCKING_LEVELS.includes(String(obj.blockingRisk).toUpperCase())) errors.push(`${where}: "blockingRisk" must be one of ${BLOCKING_LEVELS.join(", ")}`);
  if ("customRules" in obj) {
    if (!plain(obj.customRules)) errors.push(`${where}: "customRules" must be an object`);
    else for (const [k, v] of Object.entries(obj.customRules)) {
      if (!["apiFiles", "coreFiles"].includes(k)) errors.push(`${where}: unknown key "customRules.${k}" (allowed: apiFiles, coreFiles)`);
      else if (!isStringArray(v)) errors.push(`${where}: "customRules.${k}" must be an array of glob strings`);
    }
  }
  if ("cascadeDepth" in obj && !(Number.isInteger(obj.cascadeDepth) && obj.cascadeDepth >= 1 && obj.cascadeDepth <= 8)) errors.push(`${where}: "cascadeDepth" must be an integer between 1 and 8`);
  if ("projectType" in obj && obj.projectType !== null && !PROJECT_TYPES.includes(obj.projectType)) errors.push(`${where}: "projectType" must be null or one of ${PROJECT_TYPES.join(", ")}`);
  if ("ai" in obj) {
    if (!plain(obj.ai)) errors.push(`${where}: "ai" must be an object`);
    else {
      for (const k of Object.keys(obj.ai)) if (!["provider", "model", "baseUrl"].includes(k)) errors.push(`${where}: unknown key "ai.${k}" (allowed: provider, model, baseUrl)`);
      if ("provider" in obj.ai && obj.ai.provider !== null && !AI_PROVIDERS.includes(obj.ai.provider)) errors.push(`${where}: "ai.provider" must be null or one of ${AI_PROVIDERS.join(", ")}`);
      for (const k of ["model", "baseUrl"]) if (k in obj.ai && obj.ai[k] !== null && typeof obj.ai[k] !== "string") errors.push(`${where}: "ai.${k}" must be a string or null`);
    }
  }
  return errors;
}

export function loadConfigFile(root, explicit) {
  const file = explicit ? path.resolve(explicit) : path.join(root, CONFIG_FILE);
  if (!existsSync(file)) {
    if (explicit) throw new ConfigError(`config file not found: ${file}`);
    return null;
  }
  let obj;
  try { obj = JSON.parse(readFileSync(file, "utf8")); }
  catch (e) { throw new ConfigError(`${file} is not valid JSON: ${e.message}`); }
  const errors = validateConfig(obj, path.basename(file));
  if (errors.length) throw new ConfigError(`invalid configuration in ${file}:\n  - ${errors.join("\n  - ")}`, errors);
  return { file, values: obj };
}

const normLevel = (v) => String(v).toUpperCase();

// cli = { config, ignorePatterns, languages, blockingRisk, cascadeDepth, projectType, aiProvider, aiModel, aiBaseUrl } (undefined = not given)
export function resolveConfig({ root, cli = {} } = {}) {
  const loaded = cli.config === false ? null : loadConfigFile(root, typeof cli.config === "string" ? cli.config : undefined);
  const fromFile = loaded?.values ?? {};
  const cliErrors = [];
  if (cli.languages !== undefined) for (const l of cli.languages) if (!LANGUAGES.includes(l)) cliErrors.push(`--languages: unknown language "${l}" (allowed: ${LANGUAGES.join(", ")})`);
  if (cli.blockingRisk !== undefined && !BLOCKING_LEVELS.includes(normLevel(cli.blockingRisk))) cliErrors.push(`--blocking-risk must be one of ${BLOCKING_LEVELS.join(", ")}`);
  if (cli.cascadeDepth !== undefined && !(Number.isInteger(cli.cascadeDepth) && cli.cascadeDepth >= 1 && cli.cascadeDepth <= 8)) cliErrors.push("--cascade-depth must be an integer between 1 and 8");
  if (cli.projectType !== undefined && !PROJECT_TYPES.includes(cli.projectType)) cliErrors.push(`--project-type must be one of ${PROJECT_TYPES.join(", ")}`);
  if (cli.aiProvider !== undefined && !AI_PROVIDERS.includes(cli.aiProvider)) cliErrors.push(`--ai-provider must be one of ${AI_PROVIDERS.join(", ")}`);
  if (cliErrors.length) throw new ConfigError(cliErrors.join("\n"), cliErrors);

  const sources = {};
  const pick = (key, cliValue, fileValue, fallback) => {
    if (cliValue !== undefined) { sources[key] = "cli"; return cliValue; }
    if (fileValue !== undefined) { sources[key] = "file"; return fileValue; }
    sources[key] = "default"; return fallback;
  };
  const rules = fromFile.customRules ?? {};
  const ai = fromFile.ai ?? {};
  const config = {
    ignorePatterns: [...pick("ignorePatterns", cli.ignorePatterns, fromFile.ignorePatterns, DEFAULTS.ignorePatterns)],
    languages: [...pick("languages", cli.languages, fromFile.languages, DEFAULTS.languages)],
    blockingRisk: normLevel(pick("blockingRisk", cli.blockingRisk, fromFile.blockingRisk, DEFAULTS.blockingRisk)),
    customRules: {
      apiFiles: [...pick("customRules.apiFiles", undefined, rules.apiFiles, DEFAULTS.customRules.apiFiles)],
      coreFiles: [...pick("customRules.coreFiles", undefined, rules.coreFiles, DEFAULTS.customRules.coreFiles)],
    },
    cascadeDepth: pick("cascadeDepth", cli.cascadeDepth, fromFile.cascadeDepth, DEFAULTS.cascadeDepth),
    projectType: pick("projectType", cli.projectType, fromFile.projectType, DEFAULTS.projectType),
    ai: {
      provider: pick("ai.provider", cli.aiProvider, ai.provider, DEFAULTS.ai.provider),
      model: pick("ai.model", cli.aiModel, ai.model, DEFAULTS.ai.model),
      baseUrl: pick("ai.baseUrl", cli.aiBaseUrl, ai.baseUrl, DEFAULTS.ai.baseUrl),
    },
  };
  return { config, file: loaded?.file ?? null, sources };
}

// ---- glob matching (gitignore-flavoured, intentionally small) ------------------------------
//   "dist"        any file or folder called dist, at any depth
//   "*.snap"      any file ending in .snap, at any depth
//   "src/api/*"   anchored at the repo root (a pattern with a "/" in the middle is anchored)
//   "docs/"       a folder (trailing slash) and everything under it
//   "**"          crosses folders;  "*" and "?" never cross a "/"
// A pattern that matches a folder also matches everything inside it.
export function globToRegExp(pattern) {
  let p = pattern.trim().replace(/\\/g, "/");
  const anchoredByLeadingSlash = p.startsWith("/");
  p = p.replace(/^\.?\//, "").replace(/\/+$/, "");
  const anchored = anchoredByLeadingSlash || p.includes("/");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") { i++; if (p[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*"; }
      else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${anchored ? "" : "(?:.*/)?"}${re}$`);
}

export function makeMatcher(patterns) {
  const rx = (patterns ?? []).filter((x) => x && x.trim()).map(globToRegExp);
  if (!rx.length) return () => false;
  return (file) => {
    const parts = file.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join("/");
      if (rx.some((r) => r.test(prefix))) return true;
    }
    return false;
  };
}

// Numeric threshold: a risk level at or above it becomes BLOCK (0 low, 1 medium, 2 high).
export const blockThreshold = (blockingRisk) => (blockingRisk === "MEDIUM" ? 1 : blockingRisk === "NONE" ? Infinity : 2);
