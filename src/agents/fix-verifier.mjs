// Phase 9 agent: applies a proposed patch in an isolated git worktree (the developer's own checkout
// is never touched), runs the project's tests, and re-runs fallout's own analysis against the same
// base to confirm the patch does not leave a new BLOCK behind. Fully deterministic — no AI provider
// needed, same as the rest of core/. "Fix" here is any patch file: a production code fix, generated
// tests, or a docs correction.
import { mkdtempSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { repoRoot, listFiles } from "../core/git.mjs";
import { cleanSpawnEnv } from "../utils/util.mjs";
import { analyze, detectTestCommand, makeReader } from "../core/analyze.mjs";

export class VerifyError extends Error {
  constructor(message, code) { super(message); this.name = "VerifyError"; this.code = code; }
}

const git = (cwd, args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });

// Isolates the verification in a temporary worktree checked out from `ref` (default: current HEAD),
// so neither the index nor the working tree of the developer's own checkout is ever touched.
// With `keep: true` the worktree is left in place (for inspection) instead of being removed.
export function withWorktree(repo, ref, fn, { keep = false } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "fallout-verify-"));
  rmSync(dir, { recursive: true, force: true }); // `git worktree add` requires the path not to exist yet
  try {
    git(repo, ["worktree", "add", "--detach", "-q", dir, ref ?? "HEAD"]);
  } catch (e) {
    throw new VerifyError(`could not create a worktree from "${ref ?? "HEAD"}": ${e.message}`, "worktree-failed");
  }
  if (keep) return fn(dir);
  try { return fn(dir); } finally {
    try { git(repo, ["worktree", "remove", dir, "--force"]); } catch { rmSync(dir, { recursive: true, force: true }); }
  }
}

function applyPatch(worktree, patchFile) {
  try {
    git(worktree, ["apply", "--check", patchFile]);
  } catch (e) {
    const detail = e.stderr?.toString().trim() || e.message;
    throw new VerifyError(`the patch does not apply cleanly on top of this base:\n${detail}`, "patch-failed");
  }
  git(worktree, ["apply", patchFile]);
  git(worktree, ["add", "-A"]);
  const status = git(worktree, ["status", "--porcelain"]);
  if (!status.trim()) throw new VerifyError("the patch applied but changed nothing (already applied, or an empty diff)", "empty-patch");
  // --no-verify: this commit is an internal step of the verification itself, not a real commit the
  // developer is making. Without it, a repo that also has `fallout install-hook` installed would run
  // its own pre-commit hook here — which shares .git/hooks with every worktree — re-analyzing the very
  // same patch this command exists to verify, and rejecting this internal commit over a BLOCK verdict
  // the re-analysis step below already reports on its own terms.
  git(worktree, ["commit", "-q", "--no-verify", "-m", "fallout: candidate fix (verify-fix)"]);
}

function runTests(worktree, timeoutSec) {
  const files = listFiles(worktree);
  const read = makeReader(worktree);
  const command = detectTestCommand(files, read);
  if (!command) return { ran: false, note: "no test command detected" };
  const r = spawnSync(command, { cwd: worktree, shell: true, encoding: "utf8", timeout: timeoutSec * 1000, maxBuffer: 64 * 1024 * 1024, env: { ...cleanSpawnEnv(), CI: "1" } });
  const lines = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const bad = lines.filter((l) => /(^|\s)(not ok|✖|FAIL|FAILED|ERROR|Error:|AssertionError|Traceback)/.test(l)).slice(0, 15);
  return { ran: true, command, passed: r.status === 0, timedOut: r.error?.code === "ETIMEDOUT", tail: bad.length ? bad : lines.slice(-12) };
}

// repoInput: any path inside the repo. patchFile: an absolute path to a unified diff (`git diff` /
// `git format-patch` style). base: what to compare the patched worktree against for the re-analysis
// (default: the worktree's own parent commit, i.e. "did this patch, by itself, make things worse").
export async function verifyFix({ repoInput, patchFile, base, runTests: shouldRunTests = true, testTimeout = 180, keep = false }) {
  const repo = repoRoot(repoInput);
  if (!existsSync(patchFile) || !statSync(patchFile).isFile()) throw new VerifyError(`patch file not found: ${patchFile}`, "no-patch");
  const startRef = git(repo, ["rev-parse", "HEAD"]).trim();

  return withWorktree(repo, startRef, (worktree) => {
    applyPatch(worktree, path.resolve(patchFile));
    const tests = shouldRunTests ? runTests(worktree, testTimeout) : { ran: false, note: "skipped (--skip-tests)" };
    const analysis = analyze(worktree, { base: base ?? startRef, writeExclude: false });
    const introducesBlock = !analysis.skipped && analysis.verdict === "BLOCK";
    const ok = (!tests.ran || tests.passed) && !introducesBlock;
    return { ok, patch: path.resolve(patchFile), base: base ?? startRef, tests, analysis: { skipped: analysis.skipped, verdict: analysis.verdict, risk: analysis.risk, reasons: analysis.reasons }, worktree: keep ? worktree : null };
  }, { keep });
}
