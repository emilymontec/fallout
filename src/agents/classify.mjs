// Deterministic, offline project-type classifier (no AI, no network): the always-available fallback
// and starting guess for the Context Digester. Pure function of file names + a couple of manifests.
export const PROJECT_TYPES = ["library", "api", "cli", "webapp", "monorepo", "unknown"];

const API_DEPS = ["express", "fastify", "koa", "hapi", "@nestjs/core", "restify", "flask", "fastapi", "django", "djangorestframework"];
const WEB_DEPS = ["react", "react-dom", "vue", "@angular/core", "svelte", "next", "nuxt", "solid-js"];
const tryJson = (read, f) => { try { return JSON.parse(read(f)); } catch { return null; } };

export function classifyProject({ files, read }) {
  const signals = [];
  const has = (re) => files.some((f) => re.test(f));

  if (has(/(^|\/)(lerna\.json|turbo\.json|nx\.json|pnpm-workspace\.ya?ml)$/) || tryJson(read, "package.json")?.workspaces) {
    signals.push("workspace/monorepo manifest found (lerna, turbo, nx, pnpm-workspace or package.json#workspaces)");
    return { type: "monorepo", confidence: 0.9, signals };
  }

  const pkg = files.includes("package.json") ? tryJson(read, "package.json") : null;
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies } : {};
  const hasDep = (...names) => names.some((n) => n in deps);
  const pyManifest = ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"].find((f) => files.includes(f));
  const pyText = pyManifest ? read(pyManifest) : "";

  if (pkg?.bin || (pyText && /console_scripts/.test(pyText)) || has(/(^|\/)(cli|bin)\/[^/]+\.(m|c)?[jt]s$/) || has(/(^|\/)__main__\.py$/)) {
    signals.push(pkg?.bin ? "package.json#bin is set" : "a console-script / __main__.py / bin entry point was found");
    return { type: "cli", confidence: 0.75, signals };
  }
  if (hasDep(...API_DEPS) || (pyText && /\b(flask|fastapi|django)\b/i.test(pyText)) || has(/(^|\/)(manage\.py)$/)) {
    signals.push("a server framework dependency was found (express/fastify/flask/fastapi/django/...)");
    return { type: "api", confidence: 0.75, signals };
  }
  if (hasDep(...WEB_DEPS)) {
    signals.push("a UI framework dependency was found (react/vue/angular/svelte/next/...)");
    return { type: "webapp", confidence: 0.75, signals };
  }
  if (pkg && (pkg.main || pkg.module || pkg.exports) && pkg.private !== true) {
    signals.push("package.json declares main/module/exports and is not private");
    return { type: "library", confidence: 0.65, signals };
  }
  if (!pkg && pyManifest && /\bpackages\s*=|find_packages\(/.test(pyText)) {
    signals.push(`${pyManifest} declares packages (setuptools)`);
    return { type: "library", confidence: 0.6, signals };
  }
  signals.push("no decisive signal (no package manifest, or none of the known patterns matched)");
  return { type: "unknown", confidence: 0.3, signals };
}
