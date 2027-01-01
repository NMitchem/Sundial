import { readFileSync } from "node:fs";
import { allocation } from "sundial-live";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const plan = allocation(d.scenes);
const at = (budget) => {
  if (budget < plan.range.min || budget > plan.range.max) return null;
  const r = plan.solve(budget);
  return { minutes: Object.fromEntries(d.scenes.map((s, i) => [s.id, r.amounts[i]])), value: r.value };
};
console.log(JSON.stringify({ before: at(d.budget), after: at(d.newBudget), request: { budget: plan.minBudget(d.target) } }));
