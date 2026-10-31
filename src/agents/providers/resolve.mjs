// Picks which AI engine runs the Context Digester. The analysis engine never imports this module
// directly: it only ever receives a plain { type, confidence, ... } digest, so swapping providers
// here never touches core/analyze.mjs.
import { ClaudeProvider } from "./claude.mjs";
import { OllamaProvider } from "./ollama.mjs";
import { ProviderError } from "./errors.mjs";

export const PROVIDERS = ["claude", "ollama", "none"];

// Precedence: explicit CLI flag > fallout.config.json's `ai.provider` > $FALLOUT_AI_PROVIDER >
// auto ("claude" if $ANTHROPIC_API_KEY is set, otherwise "none" — no network call is ever implied
// by default). Returns null for "none". Throws ProviderError (never a plain Error) otherwise.
export function resolveProvider({ cli = {}, cfgAi = {}, env = process.env, fetchImpl } = {}) {
  const name = cli.provider ?? cfgAi.provider ?? env.FALLOUT_AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? "claude" : "none");
  if (!PROVIDERS.includes(name)) throw new ProviderError(`unknown AI provider "${name}" (use: ${PROVIDERS.join(", ")})`, "unknown-provider");
  if (name === "none") return null;
  const model = cli.model ?? cfgAi.model;
  const baseUrl = cli.baseUrl ?? cfgAi.baseUrl;
  if (name === "claude") {
    const apiKey = env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new ProviderError('no AI provider available: set $ANTHROPIC_API_KEY, or pass --ai-provider ollama for a local model (no key needed)', "no-credentials");
    return new ClaudeProvider({ apiKey, ...(model && { model }), ...(baseUrl && { baseUrl }), ...(fetchImpl && { fetchImpl }) });
  }
  return new OllamaProvider({ ...(model && { model }), ...(baseUrl && { baseUrl }), ...(fetchImpl && { fetchImpl }) });
}
export { ProviderError };
