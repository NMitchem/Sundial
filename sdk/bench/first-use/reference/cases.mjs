import { readFileSync } from "node:fs";
import { assignment } from "sundial-live";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const solve = (fit, without) => {
  const seats = d.workers.filter((w) => w.name !== without).flatMap((w) => Array.from({ length: w.maxCases }, (_, i) => `${w.name}#${i}`));
  if (!seats.length) return null;
  const r = assignment({ tasks: d.cases, slots: seats, cost: (t, s) => { const v = fit(t, s.split("#")[0]); return v == null ? null : -v; } }).solve();
  return r.status === "optimal" ? { plan: Object.fromEntries(r.pairs.map((p) => [p.task, p.slot.split("#")[0]])), fit: -r.cost } : null;
};
const fit = (t, w) => d.fit[t][w];
const asked = solve((t, w) => (t === d.request.case && w !== d.request.worker ? null : fit(t, w)));
console.log(JSON.stringify({ before: solve(fit), after: solve(fit, d.leaving), request: { possible: asked !== null, fit: asked?.fit ?? null } }));
