import assert from "node:assert/strict";
import test from "node:test";
import { allocation } from "../dist/index.js";

test("valueAt and minBudget match every count pair for two small recipients", () => {
  // All nonincreasing sequences of up to three gains, with every legal minimum.
  const rows = [];
  function extend(gains) {
    for (let min = 0; min <= gains.length; min++) rows.push({ min, gains });
    if (gains.length === 3) return;
    for (const x of [-2, 0, 1]) {
      if (!gains.length || x <= gains.at(-1)) extend([...gains, x]);
    }
  }
  extend([]);
  const sum = (row, n) => row.gains.slice(0, n).reduce((s, x) => s + x, 0);
  for (const a of rows) {
    for (const b of rows) {
      const plan = allocation([{ id: "A", ...a }, { id: "B", ...b }]);
      // Enumerate allocations directly. Search feasible spend in ascending
      // order, including plateaus and the declining side of the value curve.
      const best = new Map();
      for (let x = a.min; x <= a.gains.length; x++) {
        for (let y = b.min; y <= b.gains.length; y++) {
          const value = sum(a, x) + sum(b, y);
          best.set(x + y, Math.max(value, best.get(x + y) ?? -Infinity));
        }
      }
      const budgets = [...best.keys()].sort((x, y) => x - y);
      for (const n of budgets) assert.equal(plan.valueAt(n), best.get(n));
      for (let target = -13; target <= 7; target++) {
        const first = budgets.find((n) => best.get(n) >= target);
        assert.equal(plan.minBudget(target), first ?? null);
      }
    }
  }
});

test("forked cursors retain their own snapshots across lazy indexing and opposite moves", () => {
  const rows = [
    { id: "a", gains: [-4], min: 1 },
    { id: "b", gains: [3, 3, 0, -5] },
  ];
  const parent = allocation(rows);
  const early = parent.fork();
  const first = parent.solve(2);
  const child = parent.fork();
  rows[1].gains.fill(0);
  assert.equal(early.minBudget(2), 3); // First point of a plateau. Full spend earns -3.
  assert.equal(child.valueAt(5), -3);
  assert.equal(parent.minBudget(3), null);
  const end = child.solve(5);
  assert.equal(parent.solve(2), first);
  assert.equal(parent.solve(1).value, -4);
  assert.equal(early.solve(4).value, 2);
  assert.equal(child.solve(5), end);
  assert.equal(child.fork().minBudget(-4), 1);
  assert.deepEqual(first.amounts, [1, 1]);
});

test("empty plans, signed safe limits and invalid index queries have explicit outcomes", () => {
  const empty = allocation([]);
  assert.equal(empty.valueAt(0), 0);
  assert.equal(empty.minBudget(0), 0);
  assert.equal(empty.minBudget(1), null);
  const max = Number.MAX_SAFE_INTEGER;
  const positive = allocation([{ id: "p", gains: [max - 1, 1] }]);
  assert.equal(positive.minBudget(max - 1), 1);
  assert.equal(positive.minBudget(max), 2);
  assert.equal(positive.valueAt(2), max);
  const negative = allocation([{ id: "n", gains: [-1, 1 - max], min: 1 }]);
  assert.equal(negative.valueAt(2), -max);
  assert.equal(negative.minBudget(-max), 1);
  assert.equal(negative.minBudget(0), null);
  const before = negative.solve(1);
  for (const bad of [1.5, NaN, Infinity, -Infinity, max + 1, -max - 1]) {
    assert.throws(() => negative.valueAt(bad), RangeError);
    assert.throws(() => negative.minBudget(bad), RangeError);
  }
  for (const bad of [null, "1", undefined]) {
    assert.throws(() => negative.valueAt(bad), TypeError);
    assert.throws(() => negative.minBudget(bad), TypeError);
  }
  for (const n of [0, 3]) assert.throws(() => negative.valueAt(n), RangeError);
  assert.equal(negative.solve(1), before);
});
