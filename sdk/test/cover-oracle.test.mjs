import assert from "node:assert/strict";
import test from "node:test";
import { assignment } from "../dist/index.js";

// Enumerate every injective map, including disconnected swaps. No assumptions
// about how the solver reaches a replacement, how long the path is, or whether
// a starting assignment is unique. Count edits against the actual snapshot.
function enumerate({ tasks, slots, cost }, base, locks, target) {
  const absent = base.get(target);
  const solutions = [];
  const chosen = new Map();
  const used = new Set([absent]);
  function visit(i, total, edits) {
    if (i === tasks.length) {
      solutions.push({ slot: chosen.get(target), total, edits, chosen: new Map(chosen) });
      return;
    }
    const task = tasks[i];
    for (const slot of slots) {
      if (used.has(slot)) continue;
      if (task !== target && locks.has(task) && locks.get(task) !== slot) continue;
      const price = cost(task, slot);
      if (price === null) continue;
      chosen.set(task, slot);
      used.add(slot);
      visit(i + 1, total + price, edits + Number(task !== target && base.get(task) !== slot));
      used.delete(slot);
      chosen.delete(task);
    }
  }
  visit(0, 0, 0);
  return solutions;
}

function audit(model, plan, target) {
  const snapshot = plan.solve();
  const locks = plan.locks();
  const base = new Map(snapshot.pairs.map((p) => [p.task, p.slot]));
  const owners = new Map(snapshot.pairs.map((p) => [p.slot, p.task]));
  const all = enumerate(model, base, locks, target);
  const rank = (a, b) =>
    a.total - b.total || a.edits - b.edits || model.slots.indexOf(a.slot) - model.slots.indexOf(b.slot);

  for (let k = 0; k < model.tasks.length; k++) {
    const best = new Map();
    for (const s of all) {
      if (s.edits > k) continue;
      if (!best.has(s.slot) || rank(s, best.get(s.slot)) < 0) best.set(s.slot, s);
    }
    const actual = plan.cover(target, k);
    const expected = [...best.values()].sort(rank);
    assert.deepEqual(
      actual.map((r) => r.slot),
      expected.map((s) => s.slot),
    );
    for (const result of actual) {
      const optimum = best.get(result.slot);
      assert.equal(result.status, "optimal");
      assert.equal(result.verified, true);
      assert.equal(result.maxMoves, k);
      assert.equal(result.cost, optimum.total);
      assert.equal(result.extraCost, optimum.total - snapshot.cost);
      assert.equal(result.moves.length, optimum.edits);

      // A tied plan can have a different witness. Require it to be among
      // the independently enumerated optima, then replay its exact moves.
      const chosen = new Map(result.pairs.map((p) => [p.task, p.slot]));
      assert.equal(result.pairs.length, model.tasks.length);
      assert.equal(chosen.size, model.tasks.length);
      assert(
        all.some(
          (s) =>
            s.slot === result.slot &&
            s.total === result.cost &&
            model.tasks.every((t) => s.chosen.get(t) === chosen.get(t)),
        ),
      );
      for (const p of result.pairs) assert.equal(p.cost, model.cost(p.task, p.slot));
      const replay = new Map(base).set(target, result.slot);
      let displaced = result.slot;
      for (const { task, from, to } of result.moves) {
        assert.equal(task, owners.get(displaced));
        assert.notEqual(task, target);
        assert.equal(from, displaced);
        assert.notEqual(from, to);
        replay.set(task, to);
        displaced = to;
      }
      assert(!owners.has(displaced));
      assert.deepEqual(replay, chosen);
    }
    assert.deepEqual(plan.solve(), snapshot);
    assert.deepEqual(plan.locks(), locks);
  }
}

function fixture(costs) {
  const tasks = costs.map((_, i) => "task" + i);
  const slots = costs[0].map((_, i) => "s" + i);
  const cost = (t, s) => costs[tasks.indexOf(t)][slots.indexOf(s)];
  return { tasks, slots, cost };
}

test("cover matches all injective replacements for all 4096 three-by-four eligibility graphs", () => {
  for (let mask = 0; mask < 4096; mask++) {
    const costs = Array.from({ length: 3 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => {
        const edge = i * 4 + j;
        if (!(mask & (1 << edge))) return null;
        return ((mask * (edge + 3) + edge) % 7) - 3;
      }),
    );
    const model = fixture(costs);
    const plan = assignment(model);
    const anchors = enumerate(model, new Map(), new Map(), undefined);
    if (!anchors.length) {
      assert.equal(plan.solve().status, "infeasible");
      assert.throws(() => plan.cover(model.tasks[0], 1));
      continue;
    }
    assert.equal(plan.solve().cost, Math.min(...anchors.map((p) => p.total)));
    for (const target of model.tasks) audit(model, plan, target);
  }
});

test("cover minimizes changes among equally cheap chains and supports multiple spare workers", () => {
  const model = fixture([
    [0, 4, 4, null, 12, null],
    [null, 0, 1, null, 6, 5],
    [null, null, 0, 1, 2, null],
    [null, null, null, 0, 1, null],
  ]);
  const plan = assignment(model);
  audit(model, plan, "task0");
  const replace = (k) => plan.cover("task0", k).find((r) => r.slot === "s1");
  assert.equal(replace(0), undefined);
  assert.equal(replace(1).cost, 9);
  assert.equal(replace(2).cost, 7);
  assert.equal(replace(3).moves.length, 2);
  assert.equal(replace(Number.MAX_SAFE_INTEGER).maxMoves, Number.MAX_SAFE_INTEGER);

  // A replacement can improve the objective if the absent worker was locked.
  plan.lock("task0", "s4");
  plan.lock("task2", "s2");
  assert.equal(plan.cover("task0", 0)[0].extraCost, -12);
  for (const target of model.tasks) audit(model, plan, target);
  plan.unlock("task2");
  audit(model, plan, "task0");
});

test("cover handles exact ties, long chains, signed limits and non-reusable absences", () => {
  const limit = Math.floor(Number.MAX_SAFE_INTEGER / (64 * 6 ** 2));
  for (const model of [
    fixture(Array.from({ length: 4 }, () => [0, 0, 0, 0, 0, 0])),
    fixture(
      Array.from({ length: 5 }, (_, i) =>
        Array.from({ length: 6 }, (_, j) => (j === i ? -limit : j === i + 1 ? limit : null)),
      ),
    ),
    fixture([
      [0, 1],
      [1, 0],
    ]),
    fixture([[5, -1, 0]]),
  ]) {
    const plan = assignment(model);
    for (const task of model.tasks) audit(model, plan, task);
  }
});

test("a 12-person shift needs a spare worker and permission to displace the right teammate", () => {
  // Synthetic simultaneous duties. Off-diagonal eligibility is limited to
  // 1 covering 0 and 11 covering 1, plus an optional direct substitute.
  for (const direct of [false, true]) {
    const costs = Array.from({ length: 11 }, (_, i) =>
      Array.from({ length: 12 }, (_, j) => {
        if (i === j) return 0;
        if ((i === 0 && j === 1) || (i === 1 && j === 11)) return 1;
        return direct && i === 0 && j === 11 ? 8 : null;
      }),
    );
    const model = fixture(costs);
    const plan = assignment(model);
    audit(model, plan, "task0");
    assert.equal(plan.cover("task0", 0).length, Number(direct));
    assert.equal(plan.cover("task0", 1)[0].cost, 2);
    plan.lock("task1", "s1");
    audit(model, plan, "task0");
    assert.equal(plan.cover("task0", 10).length, Number(direct));
  }
});

test("cover rejects invalid budgets, unknown tasks and a missing baseline", () => {
  const plan = assignment(fixture([[0, 1]]));
  for (const k of [-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => plan.cover("task0", k), RangeError);
  }
  assert.throws(() => plan.cover("missing", 0), RangeError);
  assert.throws(() => assignment(fixture([[null]])).cover("task0", 0));
});
