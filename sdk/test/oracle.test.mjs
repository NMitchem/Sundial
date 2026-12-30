import assert from "node:assert/strict";
import test from "node:test";
import { allocation, assignment, schedule } from "../dist/index.js";

// Independent oracles use only input data and the public API. In particular,
// compare the entire support of a choice rather than just checking the winner.
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const minCost = (plans) => Math.min(...plans.map((p) => p.cost));
const maxValue = (plans) => Math.max(...plans.map((p) => p.value));
function sameMembers(actual, expected) {
  assert.deepEqual([...actual].sort(), [...expected].sort());
}

function allAssignments(tasks, slots, cost) {
  const plans = [];
  function search(chosen, total) {
    if (chosen.length === tasks.length) {
      plans.push({ chosen, cost: total });
      return;
    }
    for (const s of slots) {
      const price = cost(tasks[chosen.length], s);
      if (price !== null && !chosen.includes(s)) search([...chosen, s], total + price);
    }
  }
  search([], 0);
  return plans;
}

function checkAssignments(model, changes) {
  const { tasks, slots, cost } = model;
  const all = allAssignments(tasks, slots, cost);
  const plan = assignment(model);
  const locks = new Map();
  const valid = (pins) => all.filter((p) => [...pins].every(([i, s]) => p.chosen[i] === s));
  function witness(actual, possible) {
    assert.equal(actual.cost, minCost(possible));
    sameMembers(
      actual.pairs.map((x) => x.task),
      tasks,
    );
    const chosen = tasks.map((t) => actual.pairs.find((x) => x.task === t).slot);
    for (const pair of actual.pairs) assert.equal(pair.cost, cost(pair.task, pair.slot));
    assert(possible.some((p) => p.cost === actual.cost && p.chosen.every((s, i) => chosen[i] === s)));
  }
  function check(actual, possible, pins = locks) {
    assert.equal(actual.status, possible.length ? "optimal" : "infeasible");
    if (possible.length) return witness(actual, possible);
    // A Hall witness must cover all neighbors, even if it contains extras
    // after forcing a choice on an already infeasible model.
    const { tasks: group, slots: neighbors } = actual.conflict;
    assert(new Set(group).size > neighbors.length);
    for (const task of group) {
      const i = tasks.indexOf(task);
      assert(i >= 0);
      for (const s of slots) {
        if ((!pins.has(i) || pins.get(i) === s) && cost(task, s) !== null) assert(neighbors.includes(s));
      }
    }
  }
  function inspect() {
    const current = valid(locks);
    check(plan.solve(), current);
    for (const [i, task] of tasks.entries()) {
      const options = plan.options(task);
      const expected = [];
      for (const s of slots) {
        const pins = new Map(locks).set(i, s);
        const forced = valid(pins);
        check(plan.preview(task, s), forced, pins);
        if (!forced.length) continue;
        expected.push(s);
        const choice = options.find((o) => o.slot === s);
        assert(choice, `missing feasible option ${task} → ${s}`);
        assert.equal(choice.extraCost, minCost(forced) - minCost(current));
        witness(choice, forced);
      }
      sameMembers(
        options.map((o) => o.slot),
        expected,
      );
    }
    check(plan.solve(), current);
  }
  inspect();
  for (const [i, s] of changes) {
    if (s === null) {
      locks.delete(i);
      plan.unlock(tasks[i]);
    } else {
      const pins = new Map(locks).set(i, s);
      const forced = valid(pins);
      check(plan.lock(tasks[i], s), forced, pins);
      if (forced.length) locks.set(i, s);
    }
    inspect(); // Includes rollback after failed locks and state following a replacement.
  }
}

test("autocomplete matches every completion and forced cost on all 512 three-by-three graphs", () => {
  const tasks = ["0", "1", "2"],
    slots = ["a", "b", "c"];
  for (let mask = 0; mask < 512; mask++) {
    const cost = (task, slot) => {
      const edge = Number(task) * slots.length + slots.indexOf(slot);
      return mask & (1 << edge) ? ((edge * 13 + mask) % 5) - 2 : null;
    };
    checkAssignments({ tasks, slots, cost }, [
      [0, "b"],
      [1, "a"],
      [0, "c"],
      [1, null],
      [0, null],
    ]);
  }
});

test("rectangular assignments preserve every other lock, including when a forced move is cheaper", () => {
  const tasks = ["x", "y", "z"],
    slots = ["a", "b", "c", "d"];
  const costs = [
    [-3, 4, null, 5],
    [3, 2, null, null],
    [null, 4, 0, 0],
  ];
  const cost = (t, s) => costs[tasks.indexOf(t)][slots.indexOf(s)];
  checkAssignments({ tasks, slots, cost }, [
    [0, "d"],
    [2, "b"],
    [0, "a"],
    [1, "b"],
    [0, "c"],
    [2, null],
    [0, "a"],
    [0, null],
  ]);
});

function allSchedules(jobs) {
  const results = [];
  for (let mask = 0; mask < 2 ** jobs.length; mask++) {
    const chosen = jobs.filter((_, i) => mask & (1 << i));
    if (chosen.some((a) => chosen.some((b) => a !== b && a.start < b.end && b.start < a.end))) continue;
    results.push({ ids: chosen.map((j) => j.id), value: sum(chosen.map((j) => j.value)) });
  }
  return results;
}

test("scheduling agrees with all subsets through mandatory losses, conflicts and unlocks", () => {
  for (let seed = 0; seed < 36; seed++) {
    const jobs = Array.from({ length: 8 }, (_, i) => {
      const start = (i * 7 + seed * i * i) % 10;
      return { id: String(i), start, end: start + 1 + ((i + seed) % 4), value: ((i * 5 + seed) % 9) - 4 };
    });
    const plans = allSchedules(jobs);
    const schedulePlan = schedule(jobs);
    const locked = new Set();
    const compatible = () => plans.filter((p) => [...locked].every((id) => p.ids.includes(id)));
    function check(result, possible) {
      if (!possible.length) return assert.equal(result.status, "infeasible");
      assert.equal(result.value, maxValue(possible));
      assert(
        possible.some(
          (p) =>
            p.value === result.value &&
            p.ids.length === result.ids.length &&
            p.ids.every((id) => result.ids.includes(id)),
        ),
      );
    }
    for (const [action, target] of [
      ["lock", "0"],
      ["lock", "3"],
      ["lock", "1"],
      ["unlock", "0"],
      ["lock", "4"],
      ["unlock", "4"],
    ]) {
      const current = compatible();
      check(schedulePlan.solve(), current);
      const options = schedulePlan.options();
      const expected = [];
      for (const { id } of jobs) {
        const forced = current.filter((p) => p.ids.includes(id));
        check(schedulePlan.preview(id), forced);
        // Independently count the minimum number of sacrificed commitments
        // among every possible schedule containing this activity.
        const containing = plans.filter((p) => p.ids.includes(id));
        const sacrifices = (p) => [...locked].filter((pin) => !p.ids.includes(pin));
        const minimum = Math.min(...containing.map((p) => sacrifices(p).length));
        const { release, result } = schedulePlan.repair(id);
        assert.equal(release.length, minimum);
        assert(release.every((pin) => locked.has(pin)));
        check(
          result,
          containing.filter((p) => sacrifices(p).every((pin) => release.includes(pin))),
        );
        if (locked.has(id) || !forced.length) continue;
        expected.push(id);
        const option = options.find((o) => o.id === id);
        assert(option);
        assert.equal(option.value, maxValue(forced));
        assert.equal(option.loss, maxValue(current) - maxValue(forced));
      }
      sameMembers(
        options.map((o) => o.id),
        expected,
      );
      if (action === "lock") {
        const forced = current.filter((p) => p.ids.includes(target));
        check(schedulePlan.lock(target), forced);
        if (forced.length) locked.add(target);
      } else {
        locked.delete(target);
        schedulePlan.unlock(target);
      }
      check(schedulePlan.solve(), compatible());
    }
  }
});

test("shifting all gains preserves the chosen amounts and changes value by budget × shift", () => {
  const rows = Array.from({ length: 85 }, (_, i) => ({
    id: String(i),
    min: i % 4,
    gains: Array.from({ length: 10 }, (_, j) => (i % 7) - j),
  }));
  const plan = allocation(rows);
  const shifted = allocation(rows.map((row) => ({ ...row, gains: row.gains.map((g) => g + 13) })));
  const { min, max } = plan.range;
  for (let k = min; k <= max; k++) {
    const a = plan.solve(k);
    const b = shifted.solve(k);
    assert.deepEqual(a.amounts, b.amounts);
    assert.equal(b.value, a.value + k * 13);
    const next = plan.preview(k < max ? k + 1 : min);
    if (k < max) {
      const changed = a.amounts.flatMap((x, i) => (x === next.amounts[i] ? [] : [i]));
      assert.equal(changed.length, 1);
      assert.equal(plan.explain(k).next, rows[changed[0]].id);
      assert.equal(next.amounts[changed[0]], a.amounts[changed[0]] + 1);
    }
    assert.deepEqual(
      plan.impact(k, next.budget).deltaAmounts,
      next.amounts.map((x, i) => x - a.amounts[i]),
    );
  }
});
