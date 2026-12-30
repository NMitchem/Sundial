import assert from "node:assert/strict";
import test from "node:test";
import { allocation } from "../dist/allocation.js";

test("allocation commits budget moves and previews alternatives without mutating the cursor", () => {
  const input = [
    { id: "north", gains: [9, 7, 3] },
    { id: "east", gains: [8, 4, -1] },
    { id: "west", gains: [2, -4], min: 1 },
  ];
  const plan = allocation(input);
  input[0].gains[0] = 0;
  input[1].id = "mutated";
  input[2].min = 0;
  assert.deepEqual(plan.range, { min: 1, max: 8 });
  const first = plan.solve(4);
  assert.deepEqual(first, {
    budget: 4,
    amounts: [2, 1, 1],
    value: 26,
    marginal: 4,
    last: 7,
    verified: true,
    range: plan.range,
  });
  assert.deepEqual(plan.explain(4), { next: "east", last: "north" });
  assert.deepEqual(plan.explain(1), { next: "north", last: null });
  assert.deepEqual(plan.explain(8), { next: null, last: "west" });
  assert.equal(plan.preview(6).value, 33);
  const drop = plan.impact(8, 4);
  assert.deepEqual(drop, { deltaAmounts: [-1, -2, -1], deltaValue: -2 });
  assert.equal(plan.solve(4), first);
  for (const result of [plan, plan.range, first, first.amounts, drop, drop.deltaAmounts, plan.explain(8)]) {
    assert(Object.isFrozen(result));
  }
  assert.throws(() => {
    first.amounts[1] = 32;
  }, TypeError);
  assert.equal(plan.solve(8).marginal, null);
  assert.equal(plan.solve(8).value, 28);
  assert.equal(plan.solve(1).last, null);
  assert.deepEqual(plan.solve(1).amounts, [0, 0, 1]);
  assert.deepEqual(plan.solve(4), first);
});

test("allocation enforces exact spend, even across negative, tied and mandatory gains", () => {
  const plan = allocation([
    { id: "a", gains: [-1, -1, -2] },
    { id: "b", gains: [-1, -3] },
    { id: "c", gains: [-90], min: 1 },
    { id: "d", gains: [] },
  ]);
  assert.deepEqual(plan.solve(3).amounts, [2, 0, 1, 0]);
  assert.deepEqual(plan.explain(3), { last: "a", next: "b" });
  assert.equal(plan.solve(6).value, -98);
  assert.equal(plan.solve(1).value, -90);
  assert.deepEqual(plan.solve(2).amounts, [1, 0, 1, 0]);
  assert.deepEqual(allocation([]).solve(0), {
    amounts: [],
    value: 0,
    verified: true,
    range: { min: 0, max: 0 },
    budget: 0,
    last: null,
    marginal: null,
  });
});

test("allocation rejects malformed input, unsafe objectives and impossible budgets", () => {
  const row = { id: "store", gains: [1, 0] };
  for (const bad of [
    undefined,
    {},
    [{ id: 42, gains: [] }],
    [null],
    [{ ...row, min: null }],
    [{ ...row, gains: "123" }],
    [{ ...row, gains: Array(2) }],
  ]) {
    assert.throws(() => allocation(bad), TypeError);
  }
  assert.throws(() => allocation([row, row]), /Duplicate/);
  assert.throws(() => allocation([{ ...row, gains: [2, -1, 0] }]), /nonincreasing/);
  const max = Number.MAX_SAFE_INTEGER;
  assert.throws(() => allocation([{ ...row, gains: [max, -1] }]), /absolute/);
  assert.throws(
    () =>
      allocation([
        { ...row, gains: [max] },
        { ...row, id: "other" },
      ]),
    /absolute/,
  );
  assert.equal(allocation([{ ...row, gains: [max] }]).solve(1).value, max);
  for (const n of [1.2, NaN, Infinity, max + 1]) {
    assert.throws(() => allocation([{ ...row, gains: [n] }]), RangeError);
  }
  const plan = allocation([row]);
  const baseline = plan.solve(1);
  for (const n of [-1, 3, 1.2, NaN, Infinity, max + 1]) {
    assert.throws(() => allocation([{ ...row, min: n }]), RangeError);
    assert.throws(() => plan.solve(n), RangeError);
    assert.throws(() => plan.preview(n), RangeError);
    assert.throws(() => plan.explain(n), RangeError);
    assert.throws(() => plan.impact(1, n), RangeError);
  }
  assert.throws(() => plan.solve("1"), TypeError);
  assert.equal(plan.solve(1), baseline);
});

// Enumerate recipient counts directly. No sorted gains, greedy choice or cursor.
function bruteForce(rows) {
  const best = [];
  function walk(i, spent, value) {
    if (i === rows.length) {
      best[spent] = Math.max(best[spent] ?? -Infinity, value);
      return;
    }
    const { min, gains } = rows[i];
    for (let x = min; x <= gains.length; x++) {
      const gain = gains.slice(0, x).reduce((a, b) => a + b, 0);
      walk(i + 1, spent + x, value + gain);
    }
  }
  walk(0, 0, 0);
  return best;
}

test("allocation agrees with exhaustive maxima for every budget, in both directions", () => {
  let seed = 271828;
  function draw(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  for (let trial = 0; trial < 100; trial++) {
    const rows = Array.from({ length: 1 + draw(5) }, (_, i) => {
      const gains = Array.from({ length: draw(6) }, () => draw(11) - 5).sort((a, b) => b - a);
      return { id: String(i), gains, min: draw(gains.length + 1) };
    });
    const best = bruteForce(rows);
    const plan = allocation(rows);
    const budgets = Object.keys(best).map(Number);
    assert.deepEqual(plan.range, { min: budgets[0], max: budgets.at(-1) });
    for (const k of budgets.concat([...budgets].reverse())) {
      const result = plan.solve(k);
      assert.equal(result.value, best[k]);
      assert.equal(result.marginal, k === plan.range.max ? null : best[k + 1] - best[k]);
      assert.equal(result.last, k === plan.range.min ? null : best[k] - best[k - 1]);
      assert.equal(
        result.amounts.reduce((sum, n) => sum + n, 0),
        k,
      );
      assert(result.amounts.every((n, i) => n >= rows[i].min && n <= rows[i].gains.length));
    }
  }
});
