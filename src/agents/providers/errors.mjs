export class ProviderError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "ProviderError";
    this.code = code; // "no-credentials" | "api-error" | "unknown-provider" | "bad-response"
  }
}
