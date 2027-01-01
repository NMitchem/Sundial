// Judge an answer from the case alone. Shares nothing with desk.mjs or HiGHS.
// Whole-number arithmetic throughout.

const fail = (reason) => { throw new Error(reason); };
// Days before this one are past.
const firstDay = (c) => c.from ?? c.absent.reduce((a, [, d]) => Math.min(a, d), c.days);
const isAway = (c, n, d) => c.absent.some(([m, e]) => m === n && e === d);
const price = (c, n, d) => (c.price ? c.price[n][d] : (c.roster[n][d] === null ? 2 : 1) + Number(d % 7 === 5 || d % 7 === 6));
// The shift worked on any day, including days before the roster starts.
const pastShift = (c, n, d) => (d >= 0 ? c.roster[n][d] : d === -1 ? c.nurses[n].last : null);
const pastWork = (c, n, d) => (d >= 0 ? c.roster[n][d] !== null : d >= -c.nurses[n].run);

/** Walk the roster day by day. Returns its price, or throws the first broken rule. */
export function checkPlan(c, plan, question = {}) {
  const start = firstDay(c), staffed = c.need.map((r) => r.map(() => 0));
  let total = 0;
  if (plan.length !== c.nurses.length) fail("nurses");
  plan.forEach((days, n) => {
    const nurse = c.nurses[n];
    if (days.length !== c.days) fail("days");
    let { run, worked, last } = nurse, changed = 0;
    days.forEach((s, d) => {
      if (s !== null && !(Number.isInteger(s) && s >= 0 && s < c.shifts.length)) fail(`shift ${n},${d}`);
      if (d < start && s !== c.roster[n][d]) fail(`past ${n},${d}`);
      if (s !== null) {
        staffed[d][s]++;
        if (isAway(c, n, d)) fail(`absent ${n},${d}`);
        if (last !== null && c.forbidden.some(([a, b]) => a === last && b === s)) fail(`after ${n},${d}`);
        if (++run > nurse.maxRun) fail(`run ${n},${d}`);
        worked++;
      } else run = 0;
      last = s;
      if (d >= start && !isAway(c, n, d) && s !== c.roster[n][d]) changed++, (total += price(c, n, d));
    });
    if (worked > nurse.maxShifts) fail(`cap ${n}`);
    if (question.involve === n && !changed) fail("question");
  });
  staffed.forEach((r, d) => r.forEach((k, s) => d >= start && k < c.need[d][s] && fail(`need ${d},${s}`)));
  if (question.take && plan[question.take[0]][question.take[1]] !== question.take[2]) fail("question");
  return total;
}

// Each rule as [cells it counts, limit, sense]. A cell is [nurse, day, shift, count].
function rule(c, name, question) {
  const start = firstDay(c), [kind, a, b, ...rest] = name, every = c.shifts.map((_, s) => s);
  const whole = (v, size) => Number.isInteger(v) && v >= 0 && v < size;
  const cells = (n, days, shifts) => days.filter((d) => d >= start).flatMap((d) => shifts.map((s) => [n, d, s, 1]));
  if (kind === "need") {
    if (!whole(a, c.days) || a < start || !whole(b, c.shifts.length)) fail("rule");
    return [c.nurses.map((_, n) => [n, a, b, 1]), c.need[a][b], 1];
  }
  if (!whole(a, c.nurses.length)) fail("rule");
  const nurse = c.nurses[a], open = Array.from({ length: c.days - start }, (_, i) => start + i);
  if (kind === "cap") {
    let before = nurse.worked;
    for (let d = 0; d < start; d++) before += Number(pastWork(c, a, d));
    return [cells(a, open, every), nurse.maxShifts - before, -1];
  }
  if (kind === "ask") {
    if (question.involve !== a) fail("rule");
    const mine = open.filter((d) => !isAway(c, a, d)), duties = mine.filter((d) => c.roster[a][d] !== null);
    return [mine.flatMap((d) => (c.roster[a][d] === null ? every.map((s) => [a, d, s, 1]) : [[a, d, c.roster[a][d], -1]])), 1 - duties.length, 1];
  }
  if (!whole(b, c.days) || b < start) fail("rule");
  if (kind === "run") {
    const days = Array.from({ length: nurse.maxRun + 1 }, (_, i) => b - i);
    return [cells(a, days, every), nurse.maxRun - days.filter((d) => d < start && pastWork(c, a, d)).length, -1];
  }
  if (kind === "after") {
    const [first, then] = rest;
    if (new Set(first).size !== first.length || new Set(then).size !== then.length) fail("rule");
    for (const x of first) for (const y of then) if (!c.forbidden.some(([p, q]) => p === x && q === y)) fail("rule");
    if (b > start) return [[...cells(a, [b - 1], first), ...cells(a, [b], then)], 1, -1];
    return [cells(a, [b], then), first.includes(pastShift(c, a, b - 1)) ? 0 : 1, -1];
  }
  fail("rule");
}

/**
 * Add up the cited rules. No roster that meets the question and the rules can
 * cost less than the result. With `impossible`, return whether the sum rules
 * the question out: either the cited rules contradict each other, or they limit
 * how far anyone can go towards the request and that falls short.
 */
export function checkProof(c, question, proof, impossible = false) {
  const start = firstDay(c), { unit } = proof, credit = new Map();
  // The past isn't a matter of proof. It happened or it didn't.
  const past = impossible && question.take?.[1] < start;
  if (past && c.roster[question.take[0]][question.take[1]] !== question.take[2]) return true;
  if (!Number.isSafeInteger(unit) || unit < 1) fail("unit");
  let sum = 0, limits = 0;
  for (const [name, times] of proof.rules) {
    const [cells, limit, sense] = rule(c, name, impossible ? {} : question);
    if (!Number.isSafeInteger(times) || Math.sign(times) !== sense) fail("sign");
    sum += times * limit;
    limits += times * limit;
    for (const [n, d, s, k] of cells) credit.set(`${n},${d},${s}`, (credit.get(`${n},${d},${s}`) ?? 0) + times * k);
  }
  const wish = new Map();
  let goal = 1, alone = 0;
  if (impossible && question.involve !== undefined) {
    const [cells, limit] = rule(c, ["ask", question.involve], question);
    for (const [n, d, s, k] of cells) wish.set(`${n},${d},${s}`, -k);
    goal = limit;
  } else if (impossible && question.take) wish.set(String(question.take), -1);
  // Each nurse then picks the best of every shift or a day off, one day at a time.
  for (let n = 0; n < c.nurses.length; n++)
    for (let d = start; d < c.days; d++) {
      if (isAway(c, n, d)) continue;
      const was = c.roster[n][d], fixed = !impossible && question.take?.[0] === n && question.take[1] === d;
      let best = fixed ? Infinity : impossible || was === null ? 0 : price(c, n, d) * unit, plain = 0;
      c.shifts.forEach((_, s) => {
        if (fixed && question.take[2] !== s) return;
        const cost = impossible ? wish.get(`${n},${d},${s}`) ?? 0 : was === s ? 0 : price(c, n, d);
        const paid = credit.get(`${n},${d},${s}`) ?? 0;
        best = Math.min(best, cost * unit - paid);
        plain = Math.min(plain, -paid);
      });
      sum += best;
      alone += plain;
    }
  if (!Number.isSafeInteger(sum) || !Number.isSafeInteger(alone + limits)) fail("range");
  if (!impossible) return Math.ceil(sum / unit);
  const asked = !past && (question.involve !== undefined || question.take !== undefined);
  return alone + limits > 0 || (asked && sum > -goal * unit);
}
