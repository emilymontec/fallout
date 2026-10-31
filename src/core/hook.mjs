// Git pre-commit hook: `fallout install-hook`. The hook is a small POSIX sh script (Git for Windows
// runs it too). It blocks the commit only when the verdict is BLOCK (analyzer exit code 2); if fallout
// itself fails (broken config, missing install) it warns and lets the commit through, so a tooling
// problem never traps a developer.
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { git } from "./git.mjs";
import { toPosix } from "../utils/util.mjs";

export const HOOK_MARK = "# fallout-hook v1";
const BACKUP = "pre-commit.fallout-backup";
const sq = (s) => `'${toPosix(String(s)).replace(/'/g, `'\\''`)}'`;

export function hookScript({ node, cli }) {
  return `#!/bin/sh
${HOOK_MARK} -- installed by 'fallout install-hook'; remove with 'fallout install-hook --uninstall'
# Skip once:  FALLOUT_SKIP=1 git commit ...   (or the standard: git commit --no-verify)
[ -n "$FALLOUT_SKIP" ] && exit 0

if command -v fallout >/dev/null 2>&1; then
  out=$(fallout analyze --working --quiet --exit-code 2>&1)
else
  out=$(${sq(node)} ${sq(cli)} analyze --working --quiet --exit-code 2>&1)
fi
status=$?

if [ "$status" -eq 2 ]; then
  printf '%s\\n' "$out"
  echo "" >&2
  echo "fallout: commit blocked (verdict BLOCK). Fix the findings above, or skip once with: FALLOUT_SKIP=1 git commit" >&2
  exit 1
fi
if [ "$status" -ne 0 ]; then
  echo "fallout: could not analyze (exit $status); commit allowed:" >&2
  printf '%s\\n' "$out" >&2
fi
exit 0
`;
}

export function hookPath(repo) {
  const rel = git(repo, ["rev-parse", "--git-path", "hooks"]).trim();
  return path.join(path.resolve(repo, rel), "pre-commit");
}

const isOurs = (file) => existsSync(file) && readFileSync(file, "utf8").includes(HOOK_MARK);

export function installHook(repo, { cli, node = process.execPath, force = false } = {}) {
  const file = hookPath(repo);
  const existed = existsSync(file);
  let backup = null;
  if (existed && !isOurs(file)) {
    if (!force) throw new Error(`a pre-commit hook already exists at ${file} and was not created by fallout. Re-run with --force to replace it (the old one is kept as ${BACKUP}).`);
    backup = path.join(path.dirname(file), BACKUP);
    renameSync(file, backup);
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, hookScript({ node, cli }));
  try { chmodSync(file, 0o755); } catch { /* not supported on this filesystem */ }
  return { file, action: backup ? "replaced" : existed ? "updated" : "created", backup };
}

export function uninstallHook(repo) {
  const file = hookPath(repo);
  if (!existsSync(file)) return { file, removed: false, reason: "no pre-commit hook installed" };
  if (!isOurs(file)) return { file, removed: false, reason: "the pre-commit hook was not created by fallout; left untouched" };
  rmSync(file);
  const backup = path.join(path.dirname(file), BACKUP);
  let restored = false;
  if (existsSync(backup)) { renameSync(backup, file); restored = true; }
  return { file, removed: true, restored };
}
