import test from "node:test";
import assert from "node:assert";
import { DashboardFormatter } from "../src/output/dashboard.mjs";

const entry = (over = {}) => ({ at: "2026-01-01T00:00:00.000Z", target: "x vs main", verdict: "OK", risk: "LOW", reasons: ["no downstream impact detected"], changedFiles: 1, touchedFiles: [], cascadingFiles: [], projectType: null, ...over });

test("with no entries, the dashboard still renders a valid, self-contained page with a clear empty state", () => {
  const html = new DashboardFormatter().format({ project: "demo", entries: [] });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /No history recorded yet/);
  assert.ok(!/<script/i.test(html));
});

test("renders verdict counts, a timeline dot per entry, and escapes untrusted content", () => {
  const entries = [
    entry({ verdict: "BLOCK", target: "<img src=x onerror=alert(1)> vs main", reasons: ["2 removed export(s) are still used by consumers"], touchedFiles: ["src/pricing.js"] }),
    entry({ verdict: "REVIEW", reasons: ["1 changed module(s) have no test that reaches them"], touchedFiles: ["src/pricing.js"] }),
    entry({ verdict: "OK" }),
  ];
  const html = new DashboardFormatter().format({ project: "demo", entries });
  assert.match(html, /class="dot high"/);
  assert.match(html, /class="dot med"/);
  assert.match(html, /class="dot low"/);
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.match(html, /Removed export still used/);
  assert.match(html, /No test reaches the change/);
  assert.match(html, /src\/pricing\.js/);
});

test("the window option limits the computed stats, consistent with computeInsights", () => {
  const entries = [...Array(5)].map(() => entry({ verdict: "BLOCK" })).concat([...Array(3)].map(() => entry({ verdict: "OK" })));
  const html = new DashboardFormatter({ window: 3 }).format({ project: "demo", entries });
  assert.match(html, /showing the last 3/);
  assert.match(html, /color:var\(--low\)">3<small>OK<\/small>/);
  assert.match(html, /color:var\(--high\)">0<small>BLOCK<\/small>/);
});

test("the footer names the version and the generatedAt timestamp passed in", () => {
  const html = new DashboardFormatter({ version: "1.2.3" }).format({ project: "demo", entries: [entry()], generatedAt: "2026-05-01T00:00:00.000Z" });
  assert.match(html, /fallout 1\.2\.3/);
  assert.match(html, /2026-05-01T00:00:00\.000Z/);
});
