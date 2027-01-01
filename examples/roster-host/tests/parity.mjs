// Writes parity.jsonl: small cases, plans good and bad, and what the JavaScript
// checker says about each. Run `node tests/parity.mjs` after changing either one.
import { writeFileSync } from "node:fs";
import { checkPlan } from "../../../sdk/bench/roster/check.mjs";
import { Desk } from "../../../sdk/bench/roster/desk.mjs";

let x = 20270101;
const pick = (n) => {
  x = (x + 0x6d2b79f5) | 0;
  let t = Math.imul(x ^ (x >>> 15), 1 | x);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
const day = () => [null, 0, 1][pick(3)];

function draw() {
  const staff = 3 + pick(3), days = 4 + pick(5), from = pick(3);
  const nurses = Array.from({ length: staff }, () => {
    const run = pick(3);
    return { maxRun: 2 + pick(4), maxShifts: 3 + pick(6), worked: run + pick(2), run, last: run ? pick(2) : null };
  });
  const roster = nurses.map(() => Array.from({ length: days }, day));
  const c = { days, shifts: ["Early", "Late"], forbidden: pick(4) ? [[1, 0]] : [], need: Array.from({ length: days }, () => [pick(3) ? 1 : 0, pick(3) ? 1 : 0]), nurses, roster, absent: [], from };
  for (let i = pick(3); i >= 0; i--) c.absent.push([pick(staff), from + pick(days - from)]);
  if (!pick(4)) c.price = nurses.map(() => Array.from({ length: days }, () => pick(5)));
  return c;
}

const lines = [], seen = {};
const judge = (c, plan) => {
  let verdict;
  try { verdict = checkPlan(c, plan); } catch (e) { verdict = e.message; }
  const kind = typeof verdict === "number" ? "legal" : verdict.split(" ")[0];
  if ((seen[kind] ?? 0) >= 90) return;
  seen[kind] = (seen[kind] ?? 0) + 1;
  lines.push(JSON.stringify({ case: c, plan, verdict }));
};
for (let i = 0; i < 1500; i++) {
  const c = draw(), desk = new Desk(c), a = desk.repair();
  desk.dispose();
  judge(c, c.roster);
  if (a.status !== "optimal") continue;
  judge(c, a.roster);
  for (let k = 0; k < 4; k++) {
    const plan = structuredClone(a.roster), n = pick(plan.length);
    plan[n][pick(c.days)] = pick(9) ? day() : 2;
    if (!pick(40)) plan.pop();
    if (!pick(40)) plan[0].pop();
    judge(c, plan);
  }
}
writeFileSync(new URL("parity.jsonl", import.meta.url), lines.join("\n") + "\n");
console.log(lines.length, seen);
