import { allocation, assignment, schedule } from "sundial-live";

const p = assignment({
  tasks: ["camera", "sound"],
  slots: ["Bea", "Zak"],
  cost: (role, who) => (role === "camera" && who === "Bea" ? null : 10),
});
const result = p.solve();
if (result.status === "optimal") {
  const person: "Bea" | "Zak" = result.pairs[0].slot;
  p.preview("camera", person);
}
// @ts-expect-error an unknown person cannot be assigned
p.lock("sound", "Eli");
// @ts-expect-error a result must be narrowed before using the plan
result.pairs;
const farm = allocation([{ id: "shot", gains: [5, 4, 3] }]);
const next: "shot" | null = farm.explain(1).next;
// @ts-expect-error snapshots never permit mutation
farm.solve(1).amounts[0] = 0;
const day = schedule([{ id: "Matinee", start: 3, end: 4, value: 5 }]);
// @ts-expect-error ids are inferred without annotations
day.lock("Lunch");
const candidate: "Bea" | "Zak" = p.fork().prices("camera")[0].slot;
p.fork().setCost("sound", candidate, null);
// @ts-expect-error branches retain the original task and slot types
p.fork().setCost("sound", "Jo", null);
const required: number | null = farm.fork().minBudget(3);
