import path from "node:path";

export const P = path.posix;
export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const norm = (s) => s.replace(/\s+/g, " ").replace(/,\s*$/, "").trim();
export const uniq = (a) => [...new Set(a)];
export const toPosix = (p) => p.replace(/\\/g, "/");
export const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
export const tryJson = (read, f) => { try { return JSON.parse(read(f)); } catch { return null; } };
// Strips npm_* / INIT_CWD vars before spawning a nested "npm test" (or similar) so a parent npm
// process (e.g. this very project's own `npm test`) never leaks its package context into the child.
export const cleanSpawnEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^npm_/i.test(k) && k !== "INIT_CWD" && k !== "NODE_TEST_CONTEXT"));
