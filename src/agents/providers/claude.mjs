// Cloud provider: Anthropic Messages API. Default engine for the Context Digester (Phase 6).
import { ProviderError } from "./errors.mjs";

export class ClaudeProvider {
  name = "claude";
  constructor({ apiKey, model = "claude-haiku-4-5", baseUrl = "https://api.anthropic.com", fetchImpl = fetch } = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
  }

  async complete({ system, prompt, maxTokens = 1024 }) {
    if (!this.apiKey) throw new ProviderError("ANTHROPIC_API_KEY is not set", "no-credentials");
    let res;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: this.model, max_tokens: maxTokens, system, messages: [{ role: "user", content: prompt }] }),
      });
    } catch (e) { throw new ProviderError(`could not reach the Claude API: ${e.message}`, "network"); }
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.json())?.error?.message ?? ""; } catch { /* ignore */ }
      throw new ProviderError(`Claude API responded ${res.status}${detail ? `: ${detail}` : ""}`, "api-error");
    }
    const data = await res.json();
    const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (!text) throw new ProviderError("Claude API returned no text content", "bad-response");
    return text;
  }
}
