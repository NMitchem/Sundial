// Judge an answer from the case alone. Shares nothing with desk.mjs or HiGHS.
// Whole-number arithmetic throughout.

const fail = (reason) => { throw new Error(reason); };
// Past 2^53 a sum rounds, and can round back to a small number that looks fine.
const exact = (x) => (Number.isSafeInteger(x) ? x : fail("range"));
// Days before this one are past.
const firstDay = (c) => c.from ?? c.absent.reduce((a, [, d]) => Math.min(a, d), c.days);
const isAway = (c, n, d) => c.absent.some(([m, e]) => m === n && e === d);
const price = (c, n, d) => (c.price ? c.price[n][d] : (c.roster[n][d] === null ? 2 : 1) + Number(d % 7 === 5 || d % 7 === 6));
// The shift worked on any day, including days before the roster starts.
const pastShift = (c, n, d) => (d >= 0 ? c.roster[n][d] : d === -1 ? c.nurses[n].last : null);
const pastWork = (c, n, d) => (d >= 0 ? c.roster[n][d] !== null : d >= -c.nurses[n].run);

/** What one permitted change means: the case and the question with it made. */
export function applyEdit(c, question, edit) {
  if (edit.askAgain === undefined) return [relax(c, edit), question];
  const keep = (question.keep ?? []).filter((k) => String(k) !== String(edit.askAgain));
  if (keep.length === (question.keep ?? []).length) fail("edit");
  return [c, { ...question, keep }];
}

function relax(c, edit) {
  const nurses = (n, field) => c.nurses.map((x, i) => (i === n ? { ...x, [field]: x[field] + 1 } : x));
  if (edit.extraShift !== undefined) return { ...c, nurses: nurses(edit.extraShift, "maxShifts") };
  if (edit.extraDayInARow !== undefined) return { ...c, nurses: nurses(edit.extraDayInARow, "maxRun") };
  const [day, shift] = edit.leaveShort;
  if (!(c.need[day][shift] > 0)) fail("edit");
  return { ...c, need: c.need.map((r, d) => (d === day ? r.map((k, s) => (s === shift ? k - 1 : k)) : r)) };
}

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
  exact(total);
  for (const [n, d] of question.keep ?? []) if (plan[n][d] !== c.roster[n][d]) fail(`kept ${n},${d}`);
  if (question.take && plan[question.take[0]][question.take[1]] !== question.take[2]) fail("question");
  if (question.avoid && plan[question.avoid[0]][question.avoid[1]] === question.avoid[2]) fail("question");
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
  let sum = 0, limits = 0, size = 0;
  // Everything added below is counted here first. While the sizes add up exactly, so does any part of them.
  const add = (x) => (exact((size += Math.abs(x))), x);
  for (const [name, times] of proof.rules) {
    const [cells, limit, sense] = rule(c, name, impossible ? {} : question);
    if (!Number.isSafeInteger(times) || Math.sign(times) !== sense) fail("sign");
    const part = add(times * limit);
    sum += part;
    limits += part;
    for (const [n, d, s, k] of cells) credit.set(`${n},${d},${s}`, (credit.get(`${n},${d},${s}`) ?? 0) + add(times * k));
  }
  const wish = new Map(), kept = new Set((question.keep ?? []).map(String));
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
      const was = c.roster[n][d];
      let choices = [null, ...c.shifts.keys()];
      if (kept.has(`${n},${d}`)) choices = [was];
      if (!impossible && question.take?.[0] === n && question.take[1] === d) choices = choices.filter((s) => s === question.take[2]);
      if (question.avoid?.[0] === n && question.avoid[1] === d) choices = choices.filter((s) => s !== question.avoid[2]);
      // A day that must stay as it is and must change leaves nothing to choose.
      if (!choices.length) return impossible || fail("question");
      let best = Infinity, plain = Infinity;
      for (const s of choices) {
        const paid = s === null ? 0 : credit.get(`${n},${d},${s}`) ?? 0;
        const cost = impossible ? (s === null ? 0 : wish.get(`${n},${d},${s}`) ?? 0) : was === s ? 0 : price(c, n, d);
        best = Math.min(best, add(cost * unit) - paid);
        plain = Math.min(plain, -paid);
      }
      sum += best;
      alone += plain;
    }
  if (!impossible) return Math.ceil(sum / unit);
  const asked = !past && (question.involve !== undefined || question.take !== undefined);
  return alone + limits > 0 || (asked && sum > -add(goal * unit));
}

const planCost = ([c, question], roster) => checkPlan(c, roster, question);

/**
 * Confirm that no cheaper permitted change would do, and that the chosen one
 * does. Every cheaper change must be ruled out by one of the supplied proofs.
 * Equally priced changes must not allow a cheaper repair. Throws otherwise.
 */
export function checkUnlock(c, question, edits, result) {
  const ruledOut = (edit) => result.proofs.some((p) => {
    try { return checkProof(...applyEdit(c, question, edit), p, true); } catch { return false; }
  });
  if (!result.proofs.some((p) => checkProof(c, question, p, true))) fail("already possible");
  if (result.status === "impossible") {
    if (!edits.every(ruledOut)) fail("unproved");
    return null;
  }
  const { edit, answer, tied } = result, price = edits.find((e) => JSON.stringify(e) === JSON.stringify(edit))?.price;
  if (price === undefined) fail("edit");
  const cost = planCost(applyEdit(c, question, edit), answer.roster);
  for (const other of edits) {
    if (other.price > price || JSON.stringify(other) === JSON.stringify(edit) || ruledOut(other)) continue;
    const proof = other.price === price && tied.find((t) => JSON.stringify(t.edit) === JSON.stringify(other))?.proof;
    if (!proof || checkProof(...applyEdit(c, question, other), proof) < cost) fail("unproved");
  }
  if (checkProof(...applyEdit(c, question, edit), answer.proof) !== cost) fail("unproved");
  return { price, cost };
}

/** The case after `k` steps of a price change. No price falls below 0. */
export function reprice(c, { days, step }, k) {
  if (!Number.isSafeInteger(k) || k < 0 || Math.abs(step) !== 1) fail("change");
  const grid = c.roster.map((r, n) => r.map((_, d) => price(c, n, d))), moved = new Set(days.map(String));
  return { ...c, price: grid.map((r, n) => r.map((p, d) => (moved.has(`${n},${d}`) ? Math.max(0, p + step * k) : p))) };
}

/** Steps where a falling price reaches 0 and stops. Between them, every plan's price is a straight line. */
export function bends(c, { days, step, most }) {
  const ends = step > 0 ? [] : days.map(([n, d]) => price(c, n, d)).filter((p) => p > 0 && p < most);
  return [...new Set([0, ...ends, most])].sort((a, b) => a - b);
}

/**
 * Confirm the first step at which a choice is best, the first at which it's
 * needed, and that no smaller step would do. Throws otherwise.
 *
 * Each point supplies a plan and a proof for both sides. Between two points with
 * no bend in between, every plan's price is a straight line, so the cheapest
 * price can't drop below the line joining two proven ones.
 */
export function checkPrefer(c, question, change, result) {
  const { take, keep } = question, { best, needed, points } = result, { most } = change;
  if (result.status === "impossible") {
    if (!checkProof(c, question, result.proof, true)) fail("unproved");
    return null;
  }
  if (!Number.isSafeInteger(most) || most < 0 || most > 1e6) fail("change");
  const step = (k) => k === null || (Number.isSafeInteger(k) && k >= 0 && k <= most);
  if (!step(best) || !step(needed) || (needed !== null && (best === null || best > needed))) fail("steps");
  const sides = [{ keep, take }, { keep, avoid: take }], last = needed ?? most;
  // With no legal repair left without it, a choice that works is needed at any price.
  if (result.never) {
    if (best !== 0 || needed !== 0 || !checkProof(c, sides[1], result.never, true)) fail("unproved");
    checkPlan(c, result.plan, sides[0]);
    return { best, needed };
  }
  const known = points.map(({ k, answers }) => {
    const at = reprice(c, change, k);
    return { k, answers, low: sides.map((q, i) => checkProof(at, q, answers[i].proof)) };
  });
  // In order, past the last claim, and with no bend hidden between two of them.
  if (!known.length || known.at(-1).k < last || known.some((p, i) => i && p.k <= known[i - 1].k)) fail("points");
  if (bends(c, change).some((k) => k <= known.at(-1).k && !known.some((p) => p.k === k))) fail("points");
  for (let k = 0, i = 0; k <= last; k++) {
    while (known[i].k < k) i++;
    const b = known[i], a = b.k === k ? b : known[i - 1], at = reprice(c, change, k), width = b.k - a.k;
    const low = sides.map((_, j) => (width ? Math.ceil(exact(exact(a.low[j] * (b.k - k)) + exact(b.low[j] * (k - a.k))) / width) : a.low[j]));
    const high = sides.map((q, j) => Math.min(...[a, b].map((p) => checkPlan(at, p.answers[j].roster, q))));
    const says = (yes, no, claim) => { if (!(claim ? yes : no)) fail("unproved"); };
    if (best === null || k <= best) says(high[0] <= low[1], low[0] > high[1], k === best);
    if (best !== null && k >= best) says(high[0] < low[1], low[0] >= high[1], k === needed);
  }
  return { best, needed };
}
