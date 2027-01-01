import assert from "node:assert/strict";
import test from "node:test";
import { checkPlan, checkPrefer, checkProof, checkUnlock } from "../bench/roster/check.mjs";
import { Desk } from "../bench/roster/desk.mjs";
import { generalUnlock } from "../bench/roster/general.mjs";
import { prefer } from "../bench/roster/prefer.mjs";
import { unlock } from "../bench/roster/unlock.mjs";

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
}

// A third statement of the rules, for one nurse at a time.
function legal(c, n, days) {
  const { maxRun, maxShifts, run, last, worked } = c.nurses[n];
  const line = [...Array(run).fill("x"), ...days.map((s) => (s === null ? "-" : "x"))].join("");
  return (
    !line.includes("x".repeat(maxRun + 1)) &&
    worked + days.filter((s) => s !== null).length <= maxShifts &&
    days.every((s, d) => !c.forbidden.some(([a, b]) => a === (d ? days[d - 1] : last) && b === s)) &&
    c.absent.every(([m, d]) => m !== n || days[d] === null)
  );
}

const weight = (c, n, d) => c.price?.[n][d] ?? (c.roster[n][d] === null ? 2 : 1) + (d % 7 > 4 ? 1 : 0);
const first = (c) => c.from ?? Math.min(...c.absent.map(([, d]) => d));
const away = (c, n, d) => c.absent.some(([m, e]) => m === n && e === d);

// Every legal roster that keeps the past, with its price.
function enumerate(c) {
  const start = first(c), choices = [null, ...c.shifts.keys()];
  const own = c.nurses.map((_, n) => {
    let lines = [c.roster[n].slice(0, start)];
    for (let d = start; d < c.days; d++) lines = lines.flatMap((l) => choices.map((s) => [...l, s]));
    return lines.filter((l) => legal(c, n, l)).map((l) => ({
      days: l,
      price: l.reduce((t, s, d) => t + (d >= start && !away(c, n, d) && s !== c.roster[n][d] ? weight(c, n, d) : 0), 0),
    }));
  });
  let plans = [{ rows: [], price: 0 }];
  for (const lines of own) plans = plans.flatMap((p) => lines.map((l) => ({ rows: [...p.rows, l.days], price: p.price + l.price })));
  return plans.filter(({ rows }) => c.need.every((r, d) => d < start || r.every((k, s) => rows.filter((l) => l[d] === s).length >= k)));
}

function draw(pick) {
  for (;;) {
    const days = 7, start = 4 + pick(2), nurses = Array.from({ length: 3 + pick(2) }, () => {
      const run = pick(2);
      return { maxShifts: 3 + pick(4), maxRun: 2 + pick(2), worked: run + pick(2), run, last: run ? pick(2) : null };
    });
    const c = { id: "small", days, shifts: ["Day", "Night"], forbidden: [[1, 0]], nurses, absent: [[0, start]] };
    if (!pick(4)) for (let n = 1; n < nurses.length; n++) if (pick(3)) c.absent.push([n, start]);
    if (!pick(5)) c.from = start - pick(3);
    c.roster = nurses.map(() => Array.from({ length: days }, () => [null, 0, 1][pick(3)]));
    if (!c.roster.every((r, n) => legal({ ...c, absent: [] }, n, r))) continue;
    if (c.roster[0][start] === null) continue;
    c.need = Array.from({ length: days }, (_, d) => c.shifts.map((_, s) => Math.max(0, c.roster.filter((r) => r[d] === s).length - (pick(4) ? 0 : 1))));
    if (pick(2)) c.price = c.roster.map((r) => r.map(() => pick(6)));
    return c;
  }
}

test("every price, plan and proof agrees with enumerating small rosters", (t) => {
  const pick = random(41), seen = { optimal: 0, impossible: 0, proved: 0 };
  for (let i = 0; i < 120; i++) {
    const c = draw(pick), all = enumerate(c), desk = new Desk(c), start = first(c);
    const judge = (q, a, fits) => {
      const costs = all.filter((p) => fits(p.rows)).map((p) => p.price), best = costs.length ? Math.min(...costs) : null;
      assert.equal(a.status, best === null ? "impossible" : "optimal");
      seen[a.status]++;
      if (best !== null) {
        assert.equal(a.cost, best);
        assert.equal(checkPlan(c, a.roster, q), best);
        const bound = checkProof(c, q, a.proof);
        assert(bound <= best);
        if (a.how !== "search") assert.equal(bound, best), seen.proved++;
        // Nothing may pass as proof that a possible request is impossible.
        assert.equal(checkProof(c, q, { unit: 1, rules: [] }, true), false);
        let accepted = false;
        try { accepted = checkProof(c, q, a.proof, true); } catch {}
        assert.equal(accepted, false);
      } else if (a.proof) assert.equal(checkProof(c, q, a.proof, true), true), seen.proved++;
      else assert(["absent", "past", "search"].includes(a.how), a.how);
    };
    judge({}, desk.repair(), () => true);
    c.nurses.forEach((_, n) => {
        judge({ involve: n }, desk.involve(n), (r) => r[n].some((s, d) => d >= start && !away(c, n, d) && s !== c.roster[n][d]));
        for (let d = start - 2; d < c.days; d++) for (const s of c.shifts.keys()) judge({ take: [n, d, s] }, desk.take(n, d, s), (r) => r[n][d] === s);
      });
    desk.dispose();
  }
  assert(seen.optimal > 900 && seen.impossible > 900 && seen.proved > 1200, JSON.stringify(seen));
  t.diagnostic(JSON.stringify(seen));
});

test("the plan checker accepts exactly the legal rosters", () => {
  const pick = random(7);
  let good = 0;
  for (let i = 0; i < 60; i++) {
    const c = draw(pick), prices = new Map(enumerate(c).map((p) => [JSON.stringify(p.rows), p.price]));
    const tries = [...[...prices.keys()].slice(0, 20).map((k) => JSON.parse(k))];
    for (let j = 0; j < 60; j++) tries.push(c.roster.map((r) => r.map((s) => (pick(6) ? s : [null, 0, 1][pick(3)]))));
    for (const plan of tries) {
      let got;
      try { got = checkPlan(c, plan); } catch {}
      assert.equal(got, prices.get(JSON.stringify(plan)));
      good += got !== undefined;
    }
  }
  assert(good > 300);
});

test("no change to a proof can raise the bound past the true price", () => {
  const pick = random(99);
  let tried = 0;
  for (let i = 0; i < 60; i++) {
    const c = draw(pick), desk = new Desk(c), best = desk.repair();
    if (best.status !== "optimal" || !best.proof.rules.length) continue;
    for (let j = 0; j < 40; j++) {
      const p = structuredClone(best.proof), k = pick(p.rules.length);
      [
        () => (p.rules[k][1] += pick(7) - 3),
        () => p.rules.splice(k, 1),
        () => p.rules.push(p.rules[k]),
        () => p.rules.push([["need", c.absent[0][1], pick(2)], 1 + pick(3)]),
        () => (p.rules[k][0][2] = pick(9)),
        () => p.rules.push([["after", 0, c.days - 1, [0], [1]], -1]),
        () => p.rules.push([["ask", 1], 2]),
        () => (p.unit = 0),
      ][pick(8)]();
      tried++;
      let bound = -Infinity;
      try { bound = checkProof(c, {}, p); } catch {}
      assert(bound <= best.cost);
    }
    desk.dispose();
  }
  assert(tried > 500);
});

test("a proof can't use numbers so large that rounding hides the gap", () => {
  // Everyone is needed and one person is off. The weights cancel exactly, so only the rounding is left.
  for (const staff of [3, 4, 5, 6, 7]) {
    const nurse = { maxRun: 5, maxShifts: 5, worked: 0, run: 0, last: null };
    const c = { days: 1, shifts: ["Day"], forbidden: [], need: [[staff]], from: 0, absent: [], nurses: Array(staff).fill(nurse), roster: Array.from({ length: staff }, (_, n) => [n ? 0 : null]) };
    const desk = new Desk(c), { cost, proof } = desk.repair();
    desk.dispose();
    assert.deepEqual([cost, checkProof(c, {}, proof)], [2, 2]);
    for (let k = 0; k < 2000; k++) {
      const forged = { unit: 1, rules: [[["need", 0, 0], Number.MAX_SAFE_INTEGER - k]] };
      let floor = -Infinity, ruledOut = false;
      try { floor = checkProof(c, {}, forged); } catch (e) { assert.equal(e.message, "range"); }
      try { ruledOut = checkProof(c, {}, forged, true); } catch (e) { assert.equal(e.message, "range"); }
      assert(floor <= cost, `${staff} people, weight 2^53 - ${k + 1}: a floor of ${floor}`);
      assert(!ruledOut, `${staff} people, weight 2^53 - ${k + 1}: called impossible`);
    }
  }
});

// Open days whose published shift somebody insists on keeping.
function refusals(c, pick, most) {
  const open = c.nurses.flatMap((_, n) => Array.from({ length: c.days - first(c) }, (_, i) => [n, first(c) + i])).filter(([n, d]) => !away(c, n, d));
  return Array.from({ length: pick(most + 1) }, () => open.splice(pick(open.length), 1)[0]).filter(Boolean);
}

function ask(c, pick, most) {
  const n = pick(c.nurses.length), q = { keep: refusals(c, pick, most) }, kind = pick(4);
  if (kind === 1) q.involve = n;
  if (kind === 2) q.take = [n, first(c) + pick(c.days - first(c)), pick(2)];
  // Somebody working a shift in the cheapest plan, so that ruling it out matters.
  if (kind === 3) {
    const plan = enumerate(c).reduce((a, p) => (!a || p.price < a.price ? p : a), null)?.rows ?? c.roster;
    const worked = plan.flatMap((r, m) => r.flatMap((s, d) => (d >= first(c) && s !== null && !away(c, m, d) ? [[m, d, s]] : [])));
    if (worked.length) q.avoid = worked[pick(worked.length)];
  }
  return q;
}

const fits = (c, q) => (r) =>
  q.keep.every(([n, d]) => r[n][d] === c.roster[n][d]) &&
  (!q.take || r[q.take[0]][q.take[1]] === q.take[2]) &&
  (!q.avoid || r[q.avoid[0]][q.avoid[1]] !== q.avoid[2]) &&
  (q.involve === undefined || r[q.involve].some((s, d) => d >= first(c) && !away(c, q.involve, d) && s !== c.roster[q.involve][d]));

const cheapest = (c, q) => enumerate(c).filter((p) => fits(c, q)(p.rows)).reduce((a, p) => (a === null || p.price < a ? p.price : a), null);

test("refusals, ruled-out shifts and new prices agree with enumeration and leave nothing behind", (t) => {
  const pick = random(77), seen = { optimal: 0, impossible: 0, proved: 0, avoid: 0, repriced: 0, searched: 0 };
  for (let i = 0; i < 90; i++) {
    let c = draw(pick);
    while (c.nurses.length * (c.days - first(c)) > 12) c = draw(pick);
    const desk = new Desk(c, { pin: false });
    for (let j = 0; j < 12; j++) {
      if (!pick(3)) desk.reprice((c = { ...c, price: c.roster.map((r) => r.map(() => pick(9))) }).price), seen.repriced++;
      const q = pick(3) ? ask(c, pick, 4) : { keep: [] }, a = desk.answer(q), best = cheapest(c, q);
      seen.avoid += q.avoid !== undefined; seen.searched += a.how.startsWith("search");
      assert.equal(a.status === "optimal" ? a.cost : null, best);
      seen[a.status]++;
      if (best !== null) {
        assert.equal(checkPlan(c, a.roster, q), best);
        assert(checkProof(c, q, a.proof) <= best);
        seen.proved += checkProof(c, q, a.proof) === best;
        assert.equal(checkProof(c, q, { unit: 1, rules: [] }, true), false);
      } else if (a.proof) assert(checkProof(c, q, a.proof, true)), seen.proved++;
    }
    desk.dispose();
  }
  t.diagnostic(JSON.stringify(seen));
  assert(seen.optimal > 250 && seen.impossible > 100 && seen.avoid > 80 && seen.repriced > 200 && seen.searched > 5);
});

test("new prices reach the integer search too, on rosters too big to enumerate", (t) => {
  const pick = random(8), seen = { asked: 0, searched: 0, again: 0 };
  for (let i = 0; i < 260; i++) {
    const days = 12, size = 7, nurses = Array.from({ length: size }, () => ({ maxShifts: 6 + pick(3), maxRun: 2 + pick(2), worked: 0, run: 0, last: null }));
    const roster = nurses.map((_, n) => {
      const r = [];
      for (let d = 0; d < days; d++) r.push([null, 0, 1, 2].filter((s) => legal({ nurses, forbidden: [[1, 0], [2, 0], [2, 1]], absent: [] }, n, [...r, s]))[pick(4)] ?? null);
      return r;
    });
    let c = { id: "mid", days, shifts: ["Early", "Late", "Night"], forbidden: [[1, 0], [2, 0], [2, 1]], nurses, roster, from: 2, absent: [[0, 3], [0, 4], [1, 6], [2, 8]].filter(([n, d]) => roster[n][d] !== null) };
    c.need = Array.from({ length: days }, (_, d) => c.shifts.map((_, s) => roster.filter((r) => r[d] === s).length));
    const desk = new Desk(c, { pin: false });
    let before = 0;
    for (let j = 0; j < 10; j++) {
      desk.reprice((c = { ...c, price: roster.map((r) => r.map(() => 1 + pick(9))) }).price);
      const q = pick(2) ? { keep: [] } : { keep: [], avoid: [3 + pick(3), 2 + pick(10), pick(3)] }, a = desk.answer(q);
      seen.asked++;
      if (!a.how.startsWith("search")) continue;
      assert.equal(a.cost ?? null, generalUnlock(c, q, []).cost ?? null);
      if (a.roster) assert.equal(checkPlan(c, a.roster, q), a.cost);
      seen.searched++; seen.again += before++ > 0;
    }
    desk.dispose();
  }
  t.diagnostic(JSON.stringify(seen));
  assert(seen.again > 20);
});

test("the cheapest rule change agrees with trying them all, and its evidence checks out", (t) => {
  const pick = random(123), seen = { unlocked: 0, impossible: 0, possible: 0, checked: 0, solved: 0, edits: 0 };
  // What each change means, written out separately from check.mjs.
  const change = (c, e) => {
    const copy = structuredClone(c);
    if (e.extraShift !== undefined) copy.nurses[e.extraShift].maxShifts++;
    if (e.extraDayInARow !== undefined) copy.nurses[e.extraDayInARow].maxRun++;
    if (e.leaveShort) copy.need[e.leaveShort[0]][e.leaveShort[1]]--;
    return copy;
  };
  const asked = (q, e) => (e.askAgain ? { ...q, keep: q.keep.filter(([n, d]) => n !== e.askAgain[0] || d !== e.askAgain[1]) } : q);
  for (let i = 0; i < 260; i++) {
    const c = draw(pick), desk = new Desk(c), q = ask(c, pick, 4), edits = q.keep.map((k) => ({ price: 1 + pick(4), askAgain: k }));
    c.nurses.forEach((_, n) => edits.push({ price: 1 + pick(3), extraShift: n }, { price: 2 + pick(3), extraDayInARow: n }));
    for (let d = first(c); d < c.days; d++) for (const s of [0, 1]) if (c.need[d][s]) edits.push({ price: 3 + pick(3), leaveShort: [d, s] });
    const r = unlock(c, desk, q, edits);
    desk.dispose();
    seen[r.status]++;
    if (cheapest(c, q) !== null) { assert.equal(r.status, "possible"); continue; }
    const works = edits.map((e) => ({ price: e.price, cost: cheapest(change(c, e), asked(q, e)) })).filter((e) => e.cost !== null).sort((a, b) => a.price - b.price || a.cost - b.cost);
    seen.solved += r.solved;
    if (r.edit) seen[Object.keys(r.edit)[1]] = (seen[Object.keys(r.edit)[1]] ?? 0) + 1;
    seen.edits += edits.length;
    if (!works.length) { assert.equal(r.status, "impossible"); if (!r.unresolved) assert.equal(checkUnlock(c, q, edits, r), null), seen.checked++; continue; }
    assert.equal(r.status, "unlocked");
    assert.deepEqual([r.edit.price, r.answer.cost], [works[0].price, works[0].cost]);
    let verdict = null;
    try { verdict = checkUnlock(c, q, edits, r); } catch (e) { assert.match(e.message, /unproved/); }
    if (verdict) {
      assert.deepEqual(verdict, works[0]);
      seen.checked++;
      // Overclaiming in any direction is refused.
      assert.throws(() => checkUnlock(c, q, edits, { ...r, proofs: [] }));
      assert.throws(() => checkUnlock(c, q, [{ ...r.edit, price: 0 }, ...edits], r));
      assert.throws(() => checkUnlock(c, q, edits, { ...r, edit: { price: 1, extraShift: 99 } }));
      assert.throws(() => checkUnlock(c, q, edits, { status: "impossible", proofs: r.proofs }));
      assert.throws(() => checkUnlock(c, q, edits, { ...r, answer: { ...r.answer, roster: c.roster } }));
    }
  }
  t.diagnostic(JSON.stringify(seen));
  assert(seen.unlocked > 40 && seen.impossible > 20 && seen.checked > 60);
});

test("the price at which a choice becomes best agrees with trying every price", (t) => {
  const pick = random(2027), seen = { impossible: 0, already: 0, best: 0, never: 0, needed: 0, tiedOnly: 0, comesBack: 0, checked: 0, unproved: 0, missing: 0, beyond: 0, solved: 0, steps: 0 };
  for (let i = 0; i < 700; i++) {
    let c = draw(pick);
    while (c.nurses.length * (c.days - first(c)) > 12) c = draw(pick); // small enough to enumerate
    const q = { take: [pick(c.nurses.length), first(c) + pick(c.days - first(c)), pick(2)], keep: refusals(c, pick, 2) };
    const legalOnes = enumerate(c).filter((p) => fits(c, { keep: q.keep })(p.rows)), some = pick(6) && legalOnes[pick(legalOnes.length)];
    if (some) for (let j = 0; j < 9 && some.rows[q.take[0]][q.take[1]] !== q.take[2]; j++) q.take = [pick(c.nurses.length), first(c) + pick(c.days - first(c)), pick(2)];
    c.price = c.roster.map((r, n) => r.map((_, d) => 4 * weight(c, n, d)));
    const open = c.nurses.flatMap((_, n) => Array.from({ length: c.days - first(c) }, (_, j) => [n, first(c) + j]));
    const days = [() => [[q.take[0], q.take[1]]], () => open.filter(([n]) => n === q.take[0]), () => open.filter(([n, d]) => c.roster[n][d] === null), () => open.filter(() => pick(2))][pick(4)]();
    const change = { days, step: pick(3) ? -1 : 1, most: 12 };
    const plans = legalOnes, [n, day, shift] = q.take;
    // Every price, by hand.
    const at = (k) => {
      const low = [Infinity, Infinity];
      for (const { rows } of plans) {
        let total = 0;
        for (const [m, d] of open) if (!away(c, m, d) && rows[m][d] !== c.roster[m][d]) total += Math.max(0, c.price[m][d] + (days.some(([x, y]) => x === m && y === d) ? change.step * k : 0));
        const side = rows[n][day] === shift ? 0 : 1;
        low[side] = Math.min(low[side], total);
      }
      return low;
    };
    const r = prefer(c, q, change), all = Array.from({ length: change.most + 1 }, (_, k) => at(k));
    if (all[0][0] === Infinity) { assert.equal(r.status, "impossible"); assert.equal(checkPrefer(c, q, change, r), null); seen.impossible++; continue; }
    const find = (f) => { const k = all.findIndex(f); return k < 0 ? null : k; };
    const best = find(([a, b]) => a <= b), needed = find(([a, b]) => a < b);
    assert.deepEqual([r.status, r.best, r.needed], ["priced", best, needed]);
    for (const k of [0, best ?? 12]) {
      const other = { ...c, price: c.price.map((row, m) => row.map((p, d) => (days.some(([x, y]) => x === m && y === d) ? Math.max(0, p + change.step * k) : p))) };
      assert.equal(generalUnlock(other, q, []).cost ?? Infinity, all[k][0]);
      assert.equal(generalUnlock(other, { keep: q.keep, avoid: q.take }, []).cost ?? Infinity, all[k][1]);
    }
    seen[best === 0 ? "already" : best === null ? "never" : "best"]++;
    seen.needed += needed !== null; seen.tiedOnly += best !== null && needed === null;
    seen.comesBack += best !== null && all.slice(best).some(([a, b]) => a > b);
    seen.solved += r.solved; seen.steps += (needed ?? change.most) + 1;
    let verdict = null;
    try { verdict = checkPrefer(c, q, change, r); } catch (e) { assert.match(e.message, /unproved/); seen.unproved++; continue; }
    assert.deepEqual(verdict, { best, needed });
    seen.checked++;
    // Any other claim is refused, whatever evidence comes with it.
    for (let k = -1; k <= change.most; k++) for (const lie of [{ best: k < 0 ? null : k }, { needed: k < 0 ? null : k }]) {
      const told = { ...r, ...lie };
      if (told.best !== best || told.needed !== needed) assert.throws(() => checkPrefer(c, q, change, told));
    }
    if (r.never) {
      // Insisting on the shift itself leaves no alternative, and that takes no rule to see.
      if (!q.keep.some(([m, d]) => m === n && d === day)) assert.throws(() => checkPrefer(c, q, change, { ...r, never: { unit: 1, rules: [] } }));
      assert.throws(() => checkPrefer(c, q, change, { ...r, plan: c.roster.map((l) => l.map(() => null)) }));
      seen.forced = (seen.forced ?? 0) + 1;
      continue;
    }
    // Leaving out a price where the lines bend, or passing off one side's plan as the other's.
    r.points.forEach(({ k }, i) => {
      const free = change.step < 0 && days.some(([m, d]) => c.price[m][d] === k);
      if (k > (needed ?? 12) || !(k === 0 || k === 12 || free)) return;
      assert.throws(() => checkPrefer(c, q, change, { ...r, points: r.points.toSpliced(i, 1) }), /points/);
      seen.missing++;
    });
    if (r.points.length > 1) assert.throws(() => checkPrefer(c, q, change, { ...r, points: [r.points[0], r.points.at(-1), ...r.points.slice(1)] }), /points/);
    // A point on the far side of a later bend can't stand in for one before it.
    const end = r.points.at(-1).k;
    if (needed !== null && needed < end && end < 12) {
      const far = new Desk({ ...c, price: c.price.map((row, m) => row.map((p, d) => (days.some(([x, y]) => x === m && y === d) ? Math.max(0, p + change.step * 12) : p))) });
      const beyond = { k: 12, answers: [{ keep: q.keep, take: q.take }, { keep: q.keep, avoid: q.take }].map((s) => far.answer(s)) };
      far.dispose();
      assert.throws(() => checkPrefer(c, q, change, { ...r, points: [...r.points.slice(0, -1), beyond] }), /points/);
      seen.beyond++;
    }
    for (const [from, to] of [[0, 1], [1, 0]])
      assert.throws(() => checkPrefer(c, q, change, { ...r, points: r.points.map((p) => ({ k: p.k, answers: p.answers.with(to, { ...p.answers[to], roster: p.answers[from].roster }) })) }), /question/);
    assert.throws(() => checkPrefer(c, q, change, { ...r, points: r.points.map((p) => ({ ...p, answers: [p.answers[1], p.answers[0]] })) }));
  }
  t.diagnostic(JSON.stringify(seen));
  assert(seen.best > 40 && seen.never > 40 && seen.needed > 40 && seen.tiedOnly > 5 && seen.comesBack > 0 && seen.checked > 120 && seen.unproved < 5 && seen.missing > 100 && seen.beyond > 0);
});

test("a shift nobody can work makes the roster impossible, with a proof", () => {
  const c = {
    days: 3, shifts: ["Day"], forbidden: [], need: [[1], [1], [1]], roster: [[0, 0, null], [null, null, 0]], absent: [[0, 1], [1, 1]],
    nurses: [0, 1].map(() => ({ maxShifts: 3, maxRun: 3, worked: 0, run: 0, last: null })),
  };
  const desk = new Desk(c);
  for (const [q, a] of [[{}, desk.repair()], [{ involve: 1 }, desk.involve(1)], [{ take: [0, 2, 0] }, desk.take(0, 2, 0)]]) {
    assert.equal(a.status, "impossible");
    assert.equal(checkProof(c, q, a.proof, true), true);
    assert.equal(checkProof(c, q, { unit: 1, rules: [] }, true), false);
  }
});

test("a roster with nobody away can still be asked about", () => {
  const c = draw(random(11));
  const open = { ...c, absent: [], from: 3, need: c.need.map((r, d) => r.map((_, s) => c.roster.filter((l) => l[d] === s).length)) };
  assert.equal(new Desk(open).repair().cost, 0);
});

test("a rule that lists one shift twice is refused", () => {
  const c = draw(random(3)), d = first(c) + 1;
  const proof = (A, B) => ({ unit: 1, rules: [[["after", 1, d, A, B], -1]] });
  assert.doesNotThrow(() => checkProof(c, {}, proof([1], [0])));
  assert.throws(() => checkProof(c, {}, proof([1, 1], [0])), /rule/);
  assert.throws(() => checkProof(c, {}, proof([1], [0, 0])), /rule/);
  assert.throws(() => checkProof(c, {}, proof([0], [1])), /rule/);
});

test("a malformed case is refused", () => {
  const c = draw(random(5));
  for (const change of [{ roster: c.roster.slice(1) }, { absent: [], from: undefined }, { from: 99 }, { from: 6, absent: [[0, 5]] }, { need: c.need.map((r) => r.slice(1)) }, { forbidden: [[0, 2]] },
    { price: c.roster }, { nurses: c.nurses.map((n) => ({ ...n, run: 1, last: null })) }, { absent: [[0, 99]] }])
    assert.throws(() => new Desk({ ...c, ...change }), /Invalid case/);
});

test("plans that break one rule are refused by name", () => {
  const c = {
    id: "ward", days: 4, shifts: ["Day", "Night"], forbidden: [[1, 0]], absent: [[0, 1]],
    nurses: [0, 1, 2].map(() => ({ maxShifts: 3, maxRun: 2, worked: 0, run: 0, last: null })),
    roster: [[0, 0, null, null], [null, null, 0, 0], [1, null, null, 1]], need: [[1, 1], [1, 0], [1, 0], [1, 1]],
  };
  const fix = [[0, null, null, null], [null, 0, 0, null], [1, null, null, 1]];
  const with_ = (n, d, s) => fix.map((r, i) => r.map((x, j) => (i === n && j === d ? s : x)));
  assert.throws(() => checkPlan(c, fix), /need 3,0/);
  const good = with_(0, 3, 0);
  assert.equal(checkPlan(c, good), 5);
  const change = (n, d, s) => good.map((r, i) => r.map((x, j) => (i === n && j === d ? s : x)));
  assert.throws(() => checkPlan(c, change(0, 1, 0)), /absent 0,1/);
  assert.throws(() => checkPlan(c, change(1, 3, 0)), /run 1,3/);
  assert.throws(() => checkPlan(c, change(2, 1, 0)), /after 2,1/);
  assert.throws(() => checkPlan(c, change(1, 0, 0)), /past 1,0/);
  assert.throws(() => checkPlan(c, good, { involve: 2 }), /question/);
  assert.throws(() => checkPlan(c, good, { take: [2, 1, 1] }), /question/);
});
