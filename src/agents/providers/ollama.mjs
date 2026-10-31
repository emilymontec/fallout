// Local provider: a model served by Ollama (https://ollama.com) on the machine. No API key, no cost,
// no data leaving the machine — the alternative to the Claude API required by the roadmap (Phase 6).
import { ProviderError } from "./errors.mjs";

export class OllamaProvider {
  name = "ollama";
  constructor({ model = "llama3", baseUrl = "http://localhost:11434", fetchImpl = fetch } = {}) {
    this.model = model;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
  }

  async complete({ system, prompt, maxTokens = 1024 }) {
    let res;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: this.model, stream: false, options: { num_predict: maxTokens }, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
      });
    } catch (e) { throw new ProviderError(`could not reach Ollama at ${this.baseUrl} (is it running? "ollama serve"): ${e.message}`, "network"); }
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.json())?.error ?? ""; } catch { /* ignore */ }
      throw new ProviderError(`Ollama responded ${res.status}${detail ? `: ${detail}` : ""}`, "api-error");
    }
    const data = await res.json();
    const text = data.message?.content;
    if (!text) throw new ProviderError("Ollama returned no content", "bad-response");
    return text;
  }
}
