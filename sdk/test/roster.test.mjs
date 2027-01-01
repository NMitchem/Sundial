import assert from "node:assert/strict";
import test from "node:test";
import { checkPlan, checkProof, checkUnlock } from "../bench/roster/check.mjs";
import { Desk } from "../bench/roster/desk.mjs";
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

// Open days whose published shift somebody insists on keeping.
function refusals(c, pick, most) {
  const open = c.nurses.flatMap((_, n) => Array.from({ length: c.days - first(c) }, (_, i) => [n, first(c) + i])).filter(([n, d]) => !away(c, n, d));
  return Array.from({ length: pick(most + 1) }, () => open.splice(pick(open.length), 1)[0]).filter(Boolean);
}

function ask(c, pick, most) {
  const n = pick(c.nurses.length), q = { keep: refusals(c, pick, most) }, kind = pick(3);
  if (kind === 1) q.involve = n;
  if (kind === 2) q.take = [n, first(c) + pick(c.days - first(c)), pick(2)];
  return q;
}

const fits = (c, q) => (r) =>
  q.keep.every(([n, d]) => r[n][d] === c.roster[n][d]) &&
  (!q.take || r[q.take[0]][q.take[1]] === q.take[2]) &&
  (q.involve === undefined || r[q.involve].some((s, d) => d >= first(c) && !away(c, q.involve, d) && s !== c.roster[q.involve][d]));

const cheapest = (c, q) => enumerate(c).filter((p) => fits(c, q)(p.rows)).reduce((a, p) => (a === null || p.price < a ? p.price : a), null);

test("refusals agree with enumeration, in any order, and leave nothing behind", (t) => {
  const pick = random(77), seen = { optimal: 0, impossible: 0, proved: 0 };
  for (let i = 0; i < 90; i++) {
    const c = draw(pick), desk = new Desk(c), before = desk.repair();
    for (let j = 0; j < 8; j++) {
      const q = ask(c, pick, 4), a = desk.answer(q), best = cheapest(c, q);
      assert.equal(a.status === "optimal" ? a.cost : null, best);
      seen[a.status]++;
      if (best !== null) {
        assert.equal(checkPlan(c, a.roster, q), best);
        assert(checkProof(c, q, a.proof) <= best);
        seen.proved += checkProof(c, q, a.proof) === best;
        assert.equal(checkProof(c, q, { unit: 1, rules: [] }, true), false);
      } else if (a.proof) assert(checkProof(c, q, a.proof, true)), seen.proved++;
    }
    const after = desk.answer({});
    assert.deepEqual([after.status, after.cost], [before.status, before.cost]);
    desk.dispose();
  }
  t.diagnostic(JSON.stringify(seen));
  assert(seen.optimal > 250 && seen.impossible > 100);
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
