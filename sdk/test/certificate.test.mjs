import assert from "node:assert/strict";
import test from "node:test";
import { assignment, verifyAssignment } from "../dist/index.js";

const wire = (plan) => JSON.parse(JSON.stringify(plan.certificate()));
const model = {
  kind: "assignment",
  tasks: ["door", "desk"],
  slots: ["Jo", "Alex", "Bea"],
  costs: [[100, 120, null], [null, 90, 95]],
};
const compile = ({ tasks, slots, costs }) => assignment({
  tasks, slots, cost: (t, s) => costs[tasks.indexOf(t)][slots.indexOf(s)],
});

test("serialized optima and shortages verify on all 512 three-by-three eligibility graphs", () => {
  for (let mask = 0; mask < 512; mask++) {
    const ids = ["__proto__", "", "🌱"];
    const costs = ids.map((_, i) => ids.map((_, j) => (mask & (1 << (3 * i + j))) ? i - j : null));
    const input = { tasks: ids, slots: ids, costs };
    assert(verifyAssignment(input, [], wire(compile(input))));
  }
  const empty = { tasks: [], slots: ["unused"], costs: [] };
  assert(verifyAssignment(empty, [], wire(compile(empty))));
});

test("a branch's certificate must still hold under the caller's own locks and costs", () => {
  const plan = compile(model);
  const old = wire(plan);
  const child = plan.fork();
  child.lock("door", "Alex");
  const locks = [...child.locks()];
  const proof = wire(child);
  assert(verifyAssignment(model, locks, proof));
  assert(!verifyAssignment(model, [], proof));
  assert(!verifyAssignment(model, locks, old));
  child.setCost("desk", "Bea", 92);
  const changed = { ...model, costs: [[100, 120, null], [null, 90, 92]] };
  assert(verifyAssignment(changed, locks, wire(child)));
  assert(!verifyAssignment(changed, locks, proof));
  assert(!verifyAssignment(model, locks, wire(child)));
  assert(verifyAssignment(model, [], old));
  // The original plan still fits, but adding a cheap unchosen edge invalidates its bound.
  assert(!verifyAssignment({ ...model, costs: [[100, 120, 0], [null, 90, 95]] }, [], old));
});

test("tampering, duplicate workers, missing pairs and fabricated lower bounds fail closed", () => {
  const plan = compile(model);
  const proof = wire(plan);
  for (const bad of [null, false, [], plan.solve(), { ...proof, status: "unknown" }]) {
    assert.equal(verifyAssignment(model, [], bad), false);
  }
  for (const mutate of [
    (p) => p.cost++,
    (p) => p.pairs.pop(),
    (p) => p.pairs[0].cost++,
    (p) => p.pairs[0].task = "unknown",
    (p) => p.pairs[1] = p.pairs[0],
    (p) => p.pairs[1].slot = "Jo",
    (p) => p.slotPrices.pop(),
    (p) => p.rowPrices[0]++,
    (p) => p.rowPrices[0] = NaN,
    (p) => p.slotPrices[0] = Number.MIN_SAFE_INTEGER - 1,
    (p) => delete p.rowPrices[1],
  ]) {
    const bad = structuredClone(proof);
    mutate(bad);
    assert.equal(verifyAssignment(model, [], bad), false);
  }
  const input = { tasks: ["a"], slots: ["x", "y"], costs: [[1, 2]] };
  const expensive = {
    status: "optimal", verified: true, cost: 2, pairs: [{ task: "a", slot: "y", cost: 2 }],
    rowPrices: [2], slotPrices: [0, 0],
  };
  assert(!verifyAssignment(input, [], expensive)); // Cheaper edge violates the dual.
  assert(!verifyAssignment(input, [], { ...expensive, rowPrices: [1], slotPrices: [0, 1] }));
});

test("a shortage needs distinct tasks and all their eligible neighbors under the stated locks", () => {
  const locks = [["door", "Alex"], ["desk", "Alex"]];
  const proof = { status: "infeasible", reason: "Two posts need the same person.",
    conflict: { tasks: ["desk", "door"], slots: ["Alex"] } };
  assert(verifyAssignment(model, locks, proof));
  assert(!verifyAssignment(model, [], proof));
  for (const conflict of [
    { tasks: ["desk", "desk"], slots: ["Alex"] },
    { tasks: ["desk", "door"], slots: [] },
    { tasks: ["desk", "door"], slots: ["Bea"] },
    { tasks: ["desk", "missing"], slots: ["Alex"] },
  ]) assert(!verifyAssignment(model, locks, { ...proof, conflict }));
});

test("reject malformed models and locks, including unsafe costs on unused edges", () => {
  const proof = wire(compile(model));
  for (const bad of [
    null, { ...model, kind: "other" }, { ...model, tasks: ["door", "door"] },
    { ...model, slots: ["Jo", "Alex", "Alex"] }, { ...model, costs: [[100], [null, 90, 95]] },
    { ...model, costs: [[100, 120, Number.MAX_SAFE_INTEGER + 1], [null, 90, 95]] },
    { ...model, costs: [[100, 120, "0"], [null, 90, 95]] },
  ]) assert.equal(verifyAssignment(bad, [], proof), false);
  for (const bad of [
    undefined, {}, [null], [["door"]], [["door", "Jo"], ["door", "Jo"]],
    [["unknown", "Alex"]], [["door", "missing"]],
  ]) assert.equal(verifyAssignment(model, bad, proof), false);
});

test("large cancelling prices use exact sums even when every field fits a JS integer", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const input = { tasks: ["a", "b"], slots: ["x", "y"], costs: [[0, null], [null, 5]] };
  const proof = { ...wire(compile(input)), rowPrices: [max, 5], slotPrices: [-max, 0] };
  assert(verifyAssignment(input, [], proof));
  // Number arithmetic rounds (max + 4) - max to 5, overstating the real bound by 1.
  assert.equal(max + 4 - max, 5);
  assert(!verifyAssignment(input, [], { ...proof, rowPrices: [max, 4] }));
});
