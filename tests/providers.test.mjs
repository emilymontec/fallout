import test from "node:test";
import assert from "node:assert";
import { ClaudeProvider } from "../src/agents/providers/claude.mjs";
import { OllamaProvider } from "../src/agents/providers/ollama.mjs";
import { resolveProvider, PROVIDERS, ProviderError } from "../src/agents/providers/resolve.mjs";

const ok = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const fail = (status, body = {}) => async () => ({ ok: false, status, json: async () => body });
const netError = async () => { throw new Error("getaddrinfo ENOTFOUND"); };

test("PROVIDERS lists claude, ollama, none", () => assert.deepStrictEqual(PROVIDERS, ["claude", "ollama", "none"]));

test("ClaudeProvider sends the Messages API shape and extracts text blocks", async () => {
  let captured;
  const fetchImpl = async (url, init) => { captured = { url, init }; return ok({ content: [{ type: "text", text: "hello" }] })(); };
  const p = new ClaudeProvider({ apiKey: "sk-x", model: "claude-haiku-4-5", fetchImpl });
  assert.strictEqual(await p.complete({ system: "sys", prompt: "hi" }), "hello");
  assert.strictEqual(captured.url, "https://api.anthropic.com/v1/messages");
  assert.strictEqual(captured.init.headers["x-api-key"], "sk-x");
  const body = JSON.parse(captured.init.body);
  assert.strictEqual(body.model, "claude-haiku-4-5");
  assert.deepStrictEqual(body.messages, [{ role: "user", content: "hi" }]);
});

test("ClaudeProvider rejects with ProviderError on missing key, HTTP error, network error or empty content", async () => {
  await assert.rejects(new ClaudeProvider({}).complete({ system: "s", prompt: "p" }), (e) => e instanceof ProviderError && e.code === "no-credentials");
  await assert.rejects(new ClaudeProvider({ apiKey: "k", fetchImpl: fail(401, { error: { message: "bad key" } }) }).complete({ system: "s", prompt: "p" }), (e) => e instanceof ProviderError && e.code === "api-error" && /401/.test(e.message) && /bad key/.test(e.message));
  await assert.rejects(new ClaudeProvider({ apiKey: "k", fetchImpl: netError }).complete({ system: "s", prompt: "p" }), (e) => e.code === "network");
  await assert.rejects(new ClaudeProvider({ apiKey: "k", fetchImpl: ok({ content: [] }) }).complete({ system: "s", prompt: "p" }), (e) => e.code === "bad-response");
});

test("OllamaProvider talks to /api/chat with stream:false and extracts message.content", async () => {
  let captured;
  const fetchImpl = async (url, init) => { captured = { url, init }; return ok({ message: { content: "local reply" } })(); };
  const p = new OllamaProvider({ model: "llama3", fetchImpl });
  assert.strictEqual(await p.complete({ system: "s", prompt: "p" }), "local reply");
  assert.strictEqual(captured.url, "http://localhost:11434/api/chat");
  const body = JSON.parse(captured.init.body);
  assert.strictEqual(body.stream, false);
  assert.strictEqual(body.model, "llama3");
});

test("OllamaProvider needs no API key and reports connection failures clearly", async () => {
  await assert.rejects(new OllamaProvider({ fetchImpl: netError }).complete({ system: "s", prompt: "p" }), (e) => e.code === "network" && /ollama serve/.test(e.message));
  await assert.rejects(new OllamaProvider({ fetchImpl: fail(500) }).complete({ system: "s", prompt: "p" }), (e) => e.code === "api-error");
});

test("resolveProvider: explicit CLI choice wins, auto-detects claude from $ANTHROPIC_API_KEY, defaults to none", () => {
  assert.strictEqual(resolveProvider({ cli: { provider: "none" }, env: { ANTHROPIC_API_KEY: "x" } }), null);
  assert.strictEqual(resolveProvider({ env: {} }), null);
  const auto = resolveProvider({ env: { ANTHROPIC_API_KEY: "sk-auto" } });
  assert.ok(auto instanceof ClaudeProvider);
  const explicit = resolveProvider({ cli: { provider: "ollama", model: "mistral", baseUrl: "http://x:1" }, env: {} });
  assert.ok(explicit instanceof OllamaProvider);
  assert.strictEqual(explicit.model, "mistral");
  assert.strictEqual(explicit.baseUrl, "http://x:1");
});

test("resolveProvider: precedence is CLI > config > env > auto, and claude without a key fails clearly", () => {
  const viaCfg = resolveProvider({ cfgAi: { provider: "ollama" }, env: { FALLOUT_AI_PROVIDER: "claude", ANTHROPIC_API_KEY: "x" } });
  assert.ok(viaCfg instanceof OllamaProvider, "config beats env");
  const viaCli = resolveProvider({ cli: { provider: "none" }, cfgAi: { provider: "ollama" }, env: {} });
  assert.strictEqual(viaCli, null, "CLI beats config");
  assert.throws(() => resolveProvider({ cli: { provider: "claude" }, env: {} }), (e) => e instanceof ProviderError && e.code === "no-credentials");
  assert.throws(() => resolveProvider({ cli: { provider: "bogus" }, env: {} }), (e) => e.code === "unknown-provider");
});
