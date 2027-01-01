// What would have to change? Three questions on the published Lisbon wards.
//
//   node changes.mjs 19 [--shard 0/4] [--out FILE]
//
// 1. Does a full repair beat putting one free nurse into each empty shift?
// 2. Someone in the plan, drawn at random, keeps declining. What does each no cost?
// 3. When no repair is left, which single change brings one back?
import { readFileSync, writeFileSync } from "node:fs";
import { checkPlan, checkProof, checkUnlock } from "./check.mjs";
import { Desk } from "./desk.mjs";
import { generalUnlock } from "./general.mjs";
import { unlock } from "./unlock.mjs";

const flag = (name, other) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other);
const ward = process.argv[2], [shard, shards] = flag("--shard", "0/1").split("/").map(Number), LIMIT = 200;
const cases = JSON.parse(readFileSync(new URL(`data/lisbon${ward}.json`, import.meta.url)));
const published = JSON.parse(readFileSync(new URL("published-changes.json", import.meta.url))).wards[ward];

const timed = (f) => { const t = performance.now(), value = f(); return [value, performance.now() - t]; };
// A checked answer: the plan is legal, and the proof either reaches its cost or is reported as short of it.
function checked(c, q, a) {
  if (a.status === "impossible") return { cost: null, proved: a.proof ? checkProof(c, q, a.proof, true) : false };
  const cost = checkPlan(c, a.roster, q);
  if (cost !== a.cost) throw new Error("cost");
  const bound = checkProof(c, q, a.proof);
  if (bound > cost) throw new Error("bound");
  return { cost, proved: bound === cost };
}

// Who declines next. `--order first` takes the earliest change instead.
function random(seed) {
  let x = seed;
  return (n) => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

const rows = [], order = flag("--order", "random");
cases.forEach((c, index) => {
  if (index % shards !== shard) return;
  const desk = new Desk(c), start = Math.min(...c.absent.map((a) => a[1])), best = checked(c, {}, desk.repair());
  const away = (n, d) => c.absent.some(([a, b]) => a === n && b === d), lost = new Set(c.absent.map((a) => a[1]));
  const open = c.nurses.flatMap((_, n) => Array.from({ length: c.days - start }, (_, i) => [n, start + i])).filter(([n, d]) => !away(n, d));

  let differs = 0;
  for (const [n, d, extra] of published[c.id].refusals) differs += (checked(c, { keep: [[n, d]] }, desk.refuse([[n, d]])).cost ?? NaN) - best.cost !== extra;
  for (const [n, d, s, extra] of published[c.id].swaps) { const r = checked(c, { take: [n, d, s] }, desk.take(n, d, s)).cost; differs += (r === null ? null : r - best.cost) !== extra; }

  const fixed = open.filter(([n, d]) => !(lost.has(d) && c.roster[n][d] === null));
  const direct = checked(c, { keep: fixed }, desk.refuse(fixed));

  const keep = [], costs = [best.cost], ms = [], draw = random(20270101 + index);
  let proved = 0, a = desk.repair();
  while (a.status === "optimal" && keep.length < LIMIT) {
    const asked = open.filter(([n, d]) => a.roster[n][d] !== c.roster[n][d]).sort((x, y) => x[1] - y[1] || x[0] - y[0]);
    if (!asked.length) break;
    keep.push(asked[order === "first" ? 0 : draw(asked.length)]);
    const [b, t] = timed(() => desk.refuse(keep)), r = checked(c, { keep }, b);
    ms.push(t); costs.push(r.cost); proved += r.proved;
    a = b;
  }

  const kinds = {}, again = [];
  if (a.status === "impossible") {
    // The price of going back to each person in turn, oldest refusal first.
    for (const k of keep) { const q = { keep: keep.filter((o) => o !== k) }; again.push(checked(c, q, desk.refuse(q.keep)).cost); }
    const q = { keep }, edits = {
      askAgain: keep.map((k) => ({ price: 1, askAgain: k })),
      extraShift: c.nurses.map((_, n) => ({ price: 1, extraShift: n })),
      extraDayInARow: c.nurses.map((_, n) => ({ price: 1, extraDayInARow: n })),
      leaveShort: c.need.flatMap((r, d) => (d < start ? [] : r.flatMap((k, s) => (k > 0 ? [{ price: 1, leaveShort: [d, s] }] : [])))),
    };
    for (const [kind, list] of Object.entries(edits)) {
      const [r, t] = timed(() => unlock(c, desk, q, list)), [g, tg] = timed(() => generalUnlock(c, q, list));
      let verdict = "checked";
      try { checkUnlock(c, q, list, r); } catch (e) { if (!/unproved/.test(e.message)) throw e; verdict = "unproved"; }
      const cost = r.answer?.cost ?? null;
      kinds[kind] = { edit: r.edit ?? null, cost, offered: list.length, solved: r.solved, unresolved: r.unresolved, verdict, agrees: (g.price === null) === (cost === null) && (cost === null || g.cost === cost), ms: t, generalMs: tg };
    }
  }
  desk.dispose();
  rows.push({ id: c.id, best: best.cost, direct: direct.cost, directProved: direct.proved, publishedDiffers: differs, refusals: keep.length, costs, proved, stuck: a.status === "impossible", kinds, again, ms });
});
if (flag("--out")) writeFileSync(flag("--out"), JSON.stringify(rows));
else console.log(JSON.stringify(rows));
