import assert from "node:assert/strict";
import test from "node:test";
import { assignment } from "../dist/index.js";

// Matrices and pins below are the oracle's own snapshots. The public plan
// must never need a second call to the original cost function, even on fork.
function start(costs) {
  let reads = 0;
  const plan = assignment({
    tasks: costs.map((_, i) => String(i)),
    slots: costs[0].map((_, j) => String(j)),
    cost(i, j) {
      assert(++reads <= costs.length * costs[0].length);
      return costs[i][j];
    },
  });
  return { plan, costs, pins: new Map() };
}

function fork({ plan, costs, pins }) {
  return { plan: plan.fork(), costs: structuredClone(costs), pins: new Map(pins) };
}

function check(answer, costs, pins) {
  let best = Infinity;
  const allowed = (i, j) => costs[i][j] !== null && (!pins.has(i) || pins.get(i) === j);
  function visit(i, used, total) {
    if (i === costs.length) {
      best = Math.min(best, total);
      return;
    }
    for (const j of Object.keys(costs[i])) {
      if (!used.includes(j) && allowed(String(i), j)) {
        visit(i + 1, [...used, j], total + costs[i][j]);
      }
    }
  }
  visit(0, [], 0);
  if (best === Infinity) {
    assert.equal(answer.status, "infeasible");
    const { tasks, slots } = answer.conflict;
    assert(new Set(tasks).size > slots.length);
    for (const i of tasks) {
      assert(Object.hasOwn(costs, i));
      for (const j of Object.keys(costs[i])) if (allowed(i, j)) assert(slots.includes(j));
    }
    return false;
  }
  assert.equal(answer.status, "optimal");
  assert.equal(answer.verified, true);
  assert.equal(answer.cost, best);
  assert.equal(answer.pairs.length, costs.length);
  assert.equal(new Set(answer.pairs.map((p) => p.task)).size, costs.length);
  assert.equal(new Set(answer.pairs.map((p) => p.slot)).size, costs.length);
  let total = 0;
  for (const { task, slot, cost } of answer.pairs) {
    assert(allowed(task, slot));
    assert.equal(cost, costs[task][slot]);
    total += cost;
  }
  assert.equal(total, best);
  return true;
}

function inspect({ plan, costs, pins }) {
  assert.deepEqual(plan.locks(), pins);
  const base = plan.solve();
  check(base, costs, pins);
  for (const i of Object.keys(costs)) {
    const prices = plan.prices(i);
    const options = plan.options(i);
    assert.deepEqual(prices, options.map(({ slot, cost, extraCost }) => ({ slot, cost, extraCost })));
    const expected = [];
    for (const j of Object.keys(costs[i])) {
      const fixed = new Map(pins).set(i, j);
      if (!check(plan.preview(i, j), costs, fixed)) continue;
      const choice = options[expected.length];
      assert.equal(choice.slot, j);
      check(choice, costs, fixed);
      assert.equal(choice.extraCost, choice.cost - base.cost);
      expected.push(j);
    }
    assert.deepEqual(options.map((o) => o.slot), expected);
    assert.deepEqual(plan.prices(i), prices);
  }
  assert.deepEqual(plan.solve(), base);
}

function change(state, i, j, price) {
  const proposed = structuredClone(state.costs);
  proposed[i][j] = price;
  const before = state.plan.solve();
  if (check(state.plan.setCost(i, j, price), proposed, state.pins)) state.costs = proposed;
  else assert.deepEqual(state.plan.solve(), before);
}

test("every one-edge toggle on all 512 three-by-three graphs, including infeasible starts", () => {
  for (let mask = 0; mask < 512; mask++) {
    const base = start(Array.from({ length: 3 }, (_, i) =>
      Array.from({ length: 3 }, (_, j) => mask & (1 << (3 * i + j)) ? i - j : null),
    ));
    for (let k = 0; k < 9; k++) {
      const child = fork(base);
      const i = String(Math.floor(k / 3)), j = String(k % 3);
      change(child, i, j, base.costs[i][j] === null ? -2 : null);
      check(child.plan.solve(), child.costs, child.pins);
    }
    inspect(base);
  }
});

test("mutating either side of a fork preserves locks, ties, cached options and failed edits", () => {
  const base = start([[0, 0, 0, null], [0, 0, null, 0], [null, 0, 0, 0]]);
  const branches = [base, fork(base)];
  let seed = 3513;
  const draw = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let step = 0; step < 300; step++) {
    const x = step % 2;
    if (step % 17 === 0) branches[x] = fork(branches[1 - x]);
    const state = branches[x];
    const { plan, costs, pins } = state;
    const i = String(draw(3)), j = String(draw(4));
    plan.prices(i);
    const op = draw(10);
    if (op < 6) change(state, i, j, [null, -2, 0, 0, 2, null][op]);
    else if (op < 8) {
      const next = new Map(pins).set(i, j);
      if (check(plan.lock(i, j), costs, next)) state.pins = next;
    } else if (op === 8) {
      pins.delete(i);
      check(plan.unlock(i), costs, pins);
    } else {
      pins.clear();
      check(plan.clear(), costs, pins);
    }
    for (const branch of branches) inspect(branch);
  }
});

test("repricing a selected, locked edge updates witnesses and cover without editing the parent", () => {
  const base = start([[100, 120, null], [null, 90, 95]]);
  base.plan.lock("0", "0");
  base.pins.set("0", "0");
  const before = base.plan.solve();
  const beforePrices = base.plan.prices("0");
  assert.deepEqual(beforePrices, [
    { slot: "0", cost: 190, extraCost: 0 },
    { slot: "1", cost: 215, extraCost: 25 },
  ]);
  const child = fork(base);
  change(child, "0", "0", null); // Locked removal fails even though a free solution exists.
  change(child, "0", "0", 111);
  assert.equal(child.plan.solve().pairs[0].cost, 111);
  assert.equal(child.plan.cover("0", 1)[0].extraCost, 14);
  change(child, "0", "2", 40);
  assert.deepEqual(child.plan.prices("0")[2], { slot: "2", cost: 130, extraCost: -71 });
  assert.equal(child.plan.cover("0", 0)[0].extraCost, -71);
  assert.equal(child.plan.clear().cost, 130);
  assert.deepEqual(base.plan.cover("0", 0), []);
  assert.equal(before.pairs[0].cost, 100);
  assert.deepEqual(base.plan.prices("0"), beforePrices);
  inspect(base);
});

test("changing an unused pairing invalidates another task's cached displacement costs", () => {
  const state = start([[0, 1, null], [null, 0, 6]]);
  const { plan } = state;
  const snapshot = plan.prices("0");
  assert.equal(snapshot[1].cost, 7);
  for (const [price, expected] of [[2, [0, 3]], [null, [0]], [0, [0, 1]]]) {
    change(state, "1", "2", price);
    assert.equal(plan.solve().cost, 0);
    assert.deepEqual(plan.prices("0").map((x) => x.cost), expected);
    assert.equal(snapshot[1].cost, 7);
  }
  inspect(state);
});

test("invalid ids and prices leave both the graph and previously prepared alternatives intact", () => {
  const state = start([[0, 0, null], [null, 0, 0]]);
  const { plan } = state;
  const limit = Math.floor(Number.MAX_SAFE_INTEGER / (64 * 3 ** 2));
  plan.options("0");
  for (const bad of [undefined, false, "0", 1.25, NaN, Infinity, -Infinity, limit + 1, -limit - 1]) {
    assert.throws(() => plan.setCost("0", "1", bad), RangeError);
  }
  assert.throws(() => plan.setCost("missing", "0", null), RangeError);
  assert.throws(() => plan.setCost("0", "missing", null), RangeError);
  assert.throws(() => plan.prices("missing"), RangeError);
  inspect(state);
  for (const value of [limit, -limit, null, 0]) {
    change(state, "1", "1", value);
    inspect(state);
  }
});
