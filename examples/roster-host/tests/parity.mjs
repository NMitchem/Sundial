// Writes parity.jsonl: small cases, plans and proofs good and bad, and what the
// JavaScript checker says about each. Run `node tests/parity.mjs` after changing
// either one.
import { writeFileSync } from "node:fs";
import { checkPlan, checkProof } from "../../../sdk/bench/roster/check.mjs";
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
  // Days someone has said no to changing.
  c.keep = [];
  for (let i = pick(4); i > 0; i--) {
    const [n, d] = [pick(staff), from + pick(days - from)];
    if (![...c.absent, ...c.keep].some(([m, e]) => m === n && e === d)) c.keep.push([n, d]);
  }
  return c;
}

const lines = [], seen = {};
const judge = (c, plan) => {
  let verdict;
  try { verdict = checkPlan(c, plan, { keep: c.keep }); } catch (e) { verdict = e.message; }
  const kind = typeof verdict === "number" ? "legal" : verdict.split(" ")[0];
  if ((seen[kind] ?? 0) >= 90) return;
  seen[kind] = (seen[kind] ?? 0) + 1;
  lines.push(JSON.stringify({ case: c, plan, verdict }));
};
// One change to an honest proof. Some are harmless, some make it say too much.
const bend = (c, proof) => {
  const p = structuredClone(proof), k = pick(p.rules.length), day = c.from + pick(c.days - c.from), staff = c.nurses.length;
  const extra = [["need", day, pick(2)], ["cap", pick(staff)], ["run", pick(staff), day], ["after", pick(staff), day, [1], [0]]][pick(4)], sign = extra[0] === "need" ? 1 : -1;
  const changes = {
    weight: () => (p.rules[k][1] += pick(7) - 3),
    dropped: () => p.rules.splice(k, 1),
    repeated: () => p.rules.push(p.rules[k]),
    extra: () => p.rules.push([extra, sign * (1 + pick(3))]),
    sign: () => p.rules.push([extra, -sign]),
    place: () => (p.rules[k][0][1 + pick(2)] = pick(12)),
    past: () => p.rules.push([[["need", pick(c.from + 1), pick(2)], ["run", pick(staff), pick(c.from + 1)], ["after", pick(staff), pick(c.from + 1), [1], [0]]][pick(3)], pick(2) ? 1 : -1]),
    unit: () => (p.unit = pick(4)),
    rest: () => p.rules.push([["after", pick(staff), day, [pick(2)], [pick(2)]], -1]),
    twice: () => p.rules.push([["after", pick(staff), day, pick(2) ? [1, 1] : [1], pick(2) ? [0, 0] : [0]], -1]),
    kind: () => p.rules.push([[["ask", "rest"][pick(2)], pick(staff)], 1]),
    huge: () => p.rules.push([extra, sign * (Number.MAX_SAFE_INTEGER - pick(50))]),
  };
  const how = Object.keys(changes)[pick(12)];
  changes[how]();
  return [p, how];
};
const weigh = (c, proof, how = "honest") => {
  let floor;
  try { floor = checkProof(c, { keep: c.keep }, proof); } catch (e) { floor = e.message; }
  // Count each kind of tampering by itself, so none is left to chance.
  const kind = `${how}, ${typeof floor === "number" ? "floor" : floor}`;
  if ((seen[kind] ?? 0) >= 40) return;
  seen[kind] = (seen[kind] ?? 0) + 1;
  lines.push(JSON.stringify({ case: c, proof, floor }));
};
for (let i = 0; i < 1500; i++) {
  const c = draw(), desk = new Desk(c), a = desk.refuse(c.keep), free = desk.repair();
  desk.dispose();
  judge(c, c.roster);
  // A repair that ignores a no.
  if (free.status === "optimal") judge(c, free.roster);
  if (a.status !== "optimal") continue;
  judge(c, a.roster);
  if (a.proof?.rules.length) {
    weigh(c, a.proof);
    for (let k = 0; k < 4; k++) weigh(c, ...bend(c, a.proof));
  }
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
