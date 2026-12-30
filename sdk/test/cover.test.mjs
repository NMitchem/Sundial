import assert from "node:assert/strict";
import test from "node:test";
import { assignment } from "../dist/assignment.js";

test("absence and reservation have different consequences and never share stale previews", () => {
  const prices = {
    Welcome: { Ada: 0, Ben: 1, Fay: 9 },
    Gallery: { Ben: 0, Ada: 1, Cy: 2 },
    Tours: { Cy: 0, Fay: 2 },
  };
  let calls = 0;
  const plan = assignment({
    tasks: Object.keys(prices),
    slots: ["Ada", "Ben", "Cy", "Fay"],
    cost(task, slot) {
      calls++;
      return prices[task][slot] ?? null;
    },
  });
  const snapshot = plan.solve();
  const reserved = plan.preview("Welcome", "Ben");
  assert.equal(reserved.cost, 2); // Ada still available for Gallery.
  assert.deepEqual(
    plan.cover("Welcome", 1).map((x) => x.slot),
    ["Fay"],
  );
  const repairs = plan.cover("Welcome", 2);
  assert.deepEqual(
    repairs.map((x) => [x.slot, x.extraCost]),
    [
      ["Ben", 5],
      ["Fay", 9],
    ],
  );
  assert.deepEqual(repairs[0].moves, [
    { task: "Gallery", from: "Ben", to: "Cy" },
    { task: "Tours", from: "Cy", to: "Fay" },
  ]);
  assert.deepEqual(plan.preview("Welcome", "Ben"), reserved);
  assert.equal(plan.solve(), snapshot);

  plan.lock("Tours", "Cy");
  assert.deepEqual(
    plan.cover("Welcome", 2).map((x) => x.slot),
    ["Fay"],
  );
  plan.lock("Welcome", "Fay");
  const fallback = plan.cover("Welcome", 0);
  assert.equal(fallback[0].slot, "Ada");
  assert.equal(fallback[0].extraCost, -9);
  assert.equal(plan.locks().get("Welcome"), "Fay");
  plan.clear();
  assert.deepEqual(plan.cover("Welcome", 2), repairs);
  assert.equal(calls, 12); // All queries reuse the original cost snapshot.

  assert.throws(() => repairs.push(null), TypeError);
  assert.throws(() => {
    repairs[0].maxMoves = 1;
  }, TypeError);
  assert.throws(() => {
    repairs[0].pairs[0].slot = "Ada";
  }, TypeError);
  assert.throws(() => {
    repairs[0].moves[0].to = "Ada";
  }, TypeError);
  assert.throws(() => repairs[0].moves.pop(), TypeError);
});

test("equal total costs prefer fewer people moved and then original slot order", () => {
  const prices = {
    Main: { W: 0, A: 0, Z: 4, B: 4 },
    Side: { A: -1, B: 3, Z: 3 },
  };
  const plan = assignment({
    tasks: ["Main", "Side"],
    slots: ["W", "A", "Z", "B"],
    cost: (task, slot) => prices[task][slot] ?? null,
  });
  assert.deepEqual(
    plan.cover("Main", 1).map((x) => [x.slot, x.cost, x.moves.length]),
    [
      ["Z", 3, 0],
      ["B", 3, 0],
      ["A", 3, 1],
    ],
  );
});

test("a longer chain with a negative move can be cheaper than the direct replacement", () => {
  const prices = {
    A: { w: 0, x: 1 },
    B: { x: 0, y: -7, spare: 5 },
    C: { y: 0, x: 8, z: 9 },
    D: { z: 0, spare: 1 },
  };
  const plan = assignment({
    tasks: Object.keys(prices),
    slots: ["w", "x", "y", "z", "spare"],
    cost: (task, slot) => prices[task][slot] ?? null,
  });
  assert.equal(plan.solve().cost, 0);
  const [best] = plan.cover("A", 3);
  assert.equal(best.cost, 4);
  assert.equal(new Set(best.pairs.map((p) => p.slot)).size, 4);
  assert.equal(best.moves.length, 3);
  assert.equal(plan.cover("A", 2)[0].cost, 6);
});
