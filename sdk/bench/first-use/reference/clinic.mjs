import { readFileSync } from "node:fs";
import { assignment } from "sundial-live";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const named = (r) => Object.fromEntries(r.pairs.map((p) => [p.task, p.slot]));
const plan = assignment({ tasks: d.posts, slots: d.staff, cost: (t, s) => d.pay[t][s] ?? null });
const best = plan.solve();
const post = best.pairs.find((p) => p.slot === d.calledOut).task;
const asked = plan.preview(d.request.post, d.request.person);
const possible = asked.status === "optimal";
console.log(JSON.stringify({
  plan: named(best),
  cost: best.cost,
  cover: plan.cover(post, d.maxOtherChanges).map((c) => ({ person: c.slot, cost: c.cost, plan: named(c) })).sort((a, b) => a.cost - b.cost),
  request: { possible, cost: possible ? asked.cost : null },
}));
