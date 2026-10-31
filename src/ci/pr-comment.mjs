// Posts (or updates) the fallout report as a single Pull Request comment using the GitHub REST API.
// No dependencies: Node 18's global fetch. The report carries a hidden marker, so re-running on a new
// push edits the same comment instead of piling up new ones.
import { readFileSync } from "node:fs";
import { MARKER } from "../output/github.mjs";

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.name = "GitHubError"; this.status = status; }
}

// Pull Request number from an Actions event payload (pull_request and pull_request_target events).
export function prNumberFromEvent(eventPath) {
  if (!eventPath) return null;
  try {
    const ev = JSON.parse(readFileSync(eventPath, "utf8"));
    return ev.pull_request?.number ?? ev.number ?? null;
  } catch { return null; }
}

export async function upsertComment({ apiUrl = "https://api.github.com", token, repo, pr, body, fetchImpl = fetch }) {
  if (!token) throw new GitHubError("no token: set GITHUB_TOKEN", 401);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) throw new GitHubError(`invalid repository "${repo}" (expected owner/name)`, 400);
  if (!Number.isInteger(pr) || pr < 1) throw new GitHubError(`invalid pull request number "${pr}"`, 400);
  const text = body.includes(MARKER) ? body : `${MARKER}\n${body}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "fallout", "Content-Type": "application/json" };
  const call = async (method, url, payload) => {
    const res = await fetchImpl(`${apiUrl}${url}`, { method, headers, body: payload ? JSON.stringify(payload) : undefined });
    if (!res.ok) throw new GitHubError(`GitHub API ${method} ${url} -> ${res.status}`, res.status);
    return res.json();
  };

  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const comments = await call("GET", `/repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`);
    existing = comments.find((c) => typeof c.body === "string" && c.body.includes(MARKER)) ?? null;
    if (comments.length < 100) break;
  }
  const saved = existing
    ? await call("PATCH", `/repos/${repo}/issues/comments/${existing.id}`, { body: text })
    : await call("POST", `/repos/${repo}/issues/${pr}/comments`, { body: text });
  return { action: existing ? "updated" : "created", url: saved.html_url ?? null };
}
