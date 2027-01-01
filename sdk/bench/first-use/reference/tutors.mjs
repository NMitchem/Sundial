import { readFileSync } from "node:fs";
import { assignment } from "sundial-live";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const named = (r) => Object.fromEntries(r.pairs.map((p) => [p.task, p.slot]));
const plan = assignment({ tasks: d.students, slots: d.tutors, cost: (t, s) => d.fee[t][s] ?? null });
for (const a of d.agreed) plan.lock(a.student, a.tutor);
const best = plan.solve();
const works = plan.setCost(d.withdrawn.student, d.withdrawn.tutor, null).status === "optimal";
const asked = works && plan.preview(d.request.student, d.request.tutor);
const possible = works && asked.status === "optimal";
console.log(JSON.stringify({
  plan: named(best),
  cost: best.cost,
  choices: works ? plan.options(d.asking).map((c) => ({ tutor: c.slot, cost: c.cost, plan: named(c) })).sort((a, b) => a.cost - b.cost) : [],
  request: { possible, cost: possible ? asked.cost : null },
}));
