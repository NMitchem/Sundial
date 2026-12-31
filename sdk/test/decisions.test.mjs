import assert from "node:assert/strict";
import test from "node:test";
import { checkDecision } from "../bench/decisions.mjs";

test("the trace checker catches stale constraints, false costs and both ways to improve a plan", () => {
  const work = { tasks: ["0", "1"], slots: ["0", "1", "2"], costs: [1, 4, 9, 5, 2, 9] };
  function plan(a, b) {
    const pairs = [a, b].map((j, i) => ({
      task: String(i), slot: String(j), cost: work.costs[i * 3 + j],
    }));
    return { pairs, cost: pairs[0].cost + pairs[1].cost };
  }
  const free = new Map(), locked = new Map([[0, 1]]);
  assert.equal(checkDecision(work, free, -1, plan(0, 1)), 3);
  assert.equal(checkDecision(work, locked, -1, plan(1, 0)), 9);
  assert.equal(checkDecision(work, free, 0, plan(1, 0)), 9);
  assert.throws(() => checkDecision(work, free, -1, plan(1, 0)), /Improving cycle/);
  assert.throws(() => checkDecision(work, free, -1, plan(0, 2)), /Improving path/);
  assert.throws(() => checkDecision(work, free, 0, plan(0, 1)));
  assert.throws(() => checkDecision(work, locked, -1, plan(0, 1)));
  assert.throws(() => checkDecision(work, free, -1, plan(0, 0)));
  assert.throws(() => checkDecision(work, free, -1, { ...plan(0, 1), cost: 0 }));
});
