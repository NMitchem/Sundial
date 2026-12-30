import assert from "node:assert/strict";
import test from "node:test";
import { assignment } from "../dist/assignment.js";

test("autocomplete excludes choices that strand another task and explains the bottleneck", () => {
  const plan = assignment({
    tasks: ["Design", "Research", "Ops"],
    slots: ["A", "B", "C"],
    cost: (task, slot) =>
      ({
        Design: { A: 1, B: 3 },
        Research: { A: 4 },
        Ops: { C: 0 },
      })[task][slot] ?? null,
  });
  assert.equal(plan.solve().cost, 7);
  assert.deepEqual(
    plan.options("Design").map((x) => x.slot),
    ["B"],
  );
  const before = plan.solve();
  const failure = plan.preview("Design", "A");
  assert.equal(failure.status, "infeasible");
  assert.deepEqual(failure.conflict, { tasks: ["Design", "Research"], slots: ["A"] });
  assert.deepEqual(plan.lock("Design", "A"), failure);
  assert.deepEqual(plan.lock("Research", "C").conflict, { tasks: ["Research"], slots: [] });
  assert.equal(plan.solve(), before);
  assert.equal(plan.locks().size, 0);
});

test("taking a spare can free a better slot for another task", () => {
  const plan = assignment({
    tasks: ["Lee", "Jo"],
    slots: ["noon", "evening", "morning"],
    cost: (task, slot) =>
      ({
        Lee: { noon: 0, evening: null, morning: 10 },
        Jo: { noon: 0, evening: 6, morning: null },
      })[task][slot],
  });
  const before = plan.solve();
  const option = plan.options("Lee").find((x) => x.slot === "morning");
  assert.equal(option.extraCost, 4);
  assert.equal(option.cost, 10);
  assert.equal(option.verified, true);
  assert.deepEqual(
    option.pairs.map((p) => p.slot),
    ["morning", "noon"],
  );
  assert.deepEqual(plan.preview("Lee", "morning").pairs, option.pairs);
  assert.equal(plan.solve(), before);
  assert.equal(plan.lock("Lee", "morning").cost, 10);
  assert.equal(plan.options("Lee").find((x) => x.slot === "noon").extraCost, -4);
  assert.equal(plan.lock("Jo", "noon").cost, 10);
  assert.equal(plan.lock("Lee", "noon").status, "infeasible");
  assert.deepEqual(
    plan.options("Lee").map((o) => o.slot),
    ["morning"],
  );
  assert.equal(plan.unlock("Jo").cost, 10);
  assert.equal(plan.unlock("Lee").cost, 6);
  plan.lock("Lee", "morning");
  assert.equal(plan.clear(), before);
  assert.equal(plan.locks().size, 0);
});

test("input arrays, lock snapshots and returned witnesses cannot corrupt the plan", () => {
  let calls = 0;
  const tasks = ["__proto__", "toString"];
  const slots = ["🌱", "☀️"];
  const plan = assignment({
    tasks,
    slots,
    cost: () => {
      calls++;
      return -3;
    },
  });
  tasks.length = slots.length = 0;
  const result = plan.lock("__proto__", "☀️");
  const locks = plan.locks();
  locks.clear();
  assert.equal(plan.locks().get("__proto__"), "☀️");
  assert.throws(() => {
    result.pairs[0].slot = "🌱";
  }, TypeError);
  assert.throws(() => {
    result.pairs.pop();
  }, TypeError);
  assert.deepEqual(
    plan.options("toString").map((o) => o.slot),
    ["🌱"],
  );
  assert.equal(result.cost, -6);
  assert.equal(calls, 4);
  assert.throws(() => plan.unlock("unknown"), RangeError);
  assert.throws(() => plan.preview("toString", "unknown"), RangeError);
});

test("empty and undersupplied models yield explicit answers", () => {
  const empty = assignment({ tasks: [], slots: [], cost: () => 0 });
  assert.deepEqual(empty.solve(), { status: "optimal", verified: true, cost: 0, pairs: [] });
  const tooFew = assignment({ tasks: ["a", "b"], slots: ["x"], cost: () => -1 });
  assert.equal(tooFew.solve().status, "infeasible");
  assert.equal(tooFew.solve().conflict.tasks.length, 2);
  assert.deepEqual(tooFew.solve().conflict.slots, ["x"]);
  assert.deepEqual(tooFew.options("a"), []);
  assert.equal(tooFew.lock("a", "x").status, "infeasible");
  const none = assignment({ tasks: ["a"], slots: [], cost: () => null });
  assert.deepEqual(none.solve().conflict, { tasks: ["a"], slots: [] });
});

test("input validation distinguishes unknown costs from forbidden edges", () => {
  const spec = { tasks: ["a"], slots: ["x"], cost: () => 1 };
  for (const bad of [false, "1", undefined, NaN, Infinity, -Infinity, 1.25, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => assignment({ ...spec, cost: () => bad }), RangeError);
  }
  assert.throws(() => assignment({ ...spec, slots: ["x", "x"] }), /Duplicate/);
  assert.throws(() => assignment({ ...spec, tasks: ["a", "a"] }), /Duplicate/);
  assert.throws(() => assignment({ ...spec, slots: [123] }), TypeError);
  assert.throws(() => assignment({ ...spec, tasks: "abc" }), TypeError);
  assert.throws(() => assignment({ ...spec, cost: null }), TypeError);
});

test("alternating large edits in disconnected components keep exact signed costs", () => {
  const ids = ["a", "b", "c", "d"];
  const C = Math.floor(Number.MAX_SAFE_INTEGER / (64 * (ids.length + 1) ** 2));
  const plan = assignment({
    tasks: ids,
    slots: ids,
    cost: (i, j) => (i < "c" !== j < "c" ? null : i === j ? -C : C),
  });
  for (let k = 0; k < 250; k++) {
    assert.equal(plan.lock("a", "b").cost, 0);
    assert.equal(plan.lock("c", "d").cost, 4 * C);
    assert.equal(plan.unlock("a").cost, 0);
    assert.equal(plan.unlock("c").cost, -4 * C);
  }
});
