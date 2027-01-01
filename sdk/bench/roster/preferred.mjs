// How far would prices have to move before a preferred nurse is the best choice?
//
//   node preferred.mjs 19 [--shard 0/4] [--out FILE]   answers, checked against a general model
//   node preferred.mjs 19 --time [--shard 0/4]         times, against solving every step
//
// For each published incident, draw nurses who could take a shift the
// absence leaves short, but aren't the cheapest way to cover it. Then move one kind of price at a time.
// Prices are in twelfths of the study's, so halves, thirds and quarters are exact.
import { readFileSync, writeFileSync } from "node:fs";
import { checkPlan, checkPrefer, reprice } from "./check.mjs";
import { Desk } from "./desk.mjs";
import { generalUnlock } from "./general.mjs";
import { prefer } from "./prefer.mjs";

const flag = (name, other) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other);
const ward = process.argv[2], timing = process.argv.includes("--time"), [shard, shards] = flag("--shard", "0/1").split("/").map(Number), UNIT = 12, PICKS = 4;
const cases = JSON.parse(readFileSync(new URL(`data/lisbon${ward}.json`, import.meta.url)));
const timed = (f) => { const t = performance.now(), value = f(); return [value, performance.now() - t]; };

function random(seed) {
  let x = seed;
  return (n) => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

// For one price there's nothing to search. The choice costs `mine`, leaving that
// day alone costs `left`, and the gap between them is the answer, unless another
// shift for the same nurse that day is cheaper still.
function subtract(c, desk, [n, d, s], mine, most) {
  const left = desk.answer({ keep: [[n, d]] }).cost ?? Infinity, others = c.shifts.map((_, t) => t).filter((t) => t !== s && t !== c.roster[n][d]);
  const gap = mine - left, rival = Math.min(...others.map((t) => desk.answer({ take: [n, d, t] }).cost ?? Infinity));
  const reach = (k, ok) => (ok && k <= most ? Math.max(0, k) : null);
  return { best: reach(gap, mine <= rival), needed: reach(gap + 1, mine < rival) };
}

// The recipe to beat: take today's two plans, one with the choice and one
// without, and find where their prices cross.
function cross(c, change, mine, other) {
  const out = { best: null, needed: null };
  for (let k = 0; k <= change.most; k++) {
    const at = reprice(c, change, k), gap = checkPlan(at, mine) - checkPlan(at, other);
    if (gap <= 0) out.best ??= k;
    if (gap < 0) { out.needed = k; break; }
  }
  return out;
}

// The plain way: both questions at every step, on one live model.
function every(c, take, change) {
  const desk = new Desk(c), out = { best: null, needed: null };
  for (let k = 0; k <= change.most && out.needed === null; k++) {
    desk.reprice(reprice(c, change, k).price);
    const mine = desk.answer({ take }).cost, other = desk.answer({ avoid: take }).cost ?? Infinity;
    if (mine <= other) out.best ??= k;
    if (mine < other) out.needed = k;
  }
  desk.dispose();
  return out;
}

const rows = [];
cases.forEach((raw, index) => {
  if (index % shards !== shard) return;
  const start = Math.min(...raw.absent.map((a) => a[1])), pick = random(20270102 + index), weekend = (d) => d % 7 > 4;
  const c = { ...raw, price: raw.roster.map((r) => r.map((s, d) => UNIT * ((s === null ? 2 : 1) + (weekend(d) ? 1 : 0)))) };
  const open = c.nurses.flatMap((_, n) => Array.from({ length: c.days - start }, (_, i) => [n, start + i]));
  const desk = new Desk(c), repair = desk.repair().cost;
  // Only shifts the absence leaves short. A surplus one needs nobody, so wanting someone on it says nothing.
  const left = (d, s) => c.roster.filter((r, m) => r[d] === s && !c.absent.some(([a, b]) => a === m && b === d)).length;
  const lost = [...new Set(c.absent.filter(([n, d]) => c.roster[n][d] !== null).map(([n, d]) => `${d},${c.roster[n][d]}`))].map((x) => x.split(",").map(Number)).filter(([d, s]) => left(d, s) < c.need[d][s]);
  const wanted = lost.flatMap(([d, s]) => c.nurses.map((_, n) => [n, d, s])), drawn = [];
  while (wanted.length && drawn.length < PICKS) {
    const take = wanted.splice(pick(wanted.length), 1)[0], a = desk.answer({ take });
    if (a.status === "optimal" && a.cost > repair) drawn.push({ take, mine: a });
  }
  for (const { take, mine } of drawn) {
    const [n, d] = take, other = desk.answer({ avoid: take });
    const changes = {
      day: { days: [[n, d]], step: -1, most: c.price[n][d] },
      nurse: { days: open.filter(([m]) => m === n), step: -1, most: 3 * UNIT },
      daysOffCheaper: { days: open.filter(([m, e]) => c.roster[m][e] === null), step: -1, most: 2 * UNIT },
      daysOffDearer: { days: open.filter(([m, e]) => c.roster[m][e] === null), step: 1, most: 3 * UNIT },
      weekendsCheaper: { days: open.filter(([, e]) => weekend(e)), step: -1, most: UNIT },
      weekendsDearer: { days: open.filter(([, e]) => weekend(e)), step: 1, most: 3 * UNIT },
    };
    for (const [kind, change] of Object.entries(changes)) {
      const [r, ms] = timed(() => prefer(c, { take }, change));
      let verdict = "checked";
      const [, checkMs] = timed(() => { try { checkPrefer(c, { take }, change, r); } catch (e) { if (!/unproved/.test(e.message)) throw e; verdict = "unproved"; } });
      const row = { id: c.id, take, kind, extra: mine.cost - repair, most: change.most, best: r.best, needed: r.needed, solved: r.solved, verdict };
      if (timing) {
        const [all, everyMs] = timed(() => every(c, take, change));
        rows.push({ ...row, agrees: all.best === r.best && all.needed === r.needed, ms, checkMs, everyMs });
        continue;
      }
      // The general model is asked afresh at both steps, the step before each, and both ends.
      const at = [...new Set([0, r.best, r.needed, r.best - 1, r.needed - 1, r.needed ?? change.most])].filter((k) => k !== null && k >= 0);
      const agrees = at.every((k) => {
        const now = reprice(c, change, k), a = generalUnlock(now, { take }, []).cost ?? Infinity, b = generalUnlock(now, { avoid: take }, []).cost ?? Infinity;
        if (r.best === null || k < r.best) return a > b;
        return (k !== r.best || a <= b) && (k === r.needed ? a < b : a >= b);
      });
      const plans = cross(c, change, mine.roster, other.roster);
      rows.push({ ...row, cross: plans, ...(kind === "day" && { subtract: subtract(c, desk, take, mine.cost, change.most) }), agrees, asked: at.length });
    }
  }
  desk.dispose();
});
if (flag("--out")) writeFileSync(flag("--out"), JSON.stringify(rows));
else console.log(JSON.stringify(rows));
