// Mixed assignment edits for bench/highs.mjs. Every ten edits restore the
// original problem, with a different set of posts and workers each time.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { assignment } from "../dist/index.js";

function trace(n, m, costs) {
  const edits = [];
  for (let i = 0; i < 100; i++) {
    const row = (17 * i) % n, col = (29 * i) % m;
    const edge = (offset) => ((row + offset) % n) * m + ((col + offset) % m);
    const [a, b, c, d] = [0, 7, 13, 23].map(edge);
    // Withdraw the cheapest qualification on a fifth post, excluding
    // workers already fixed to a and b. No solver output guides the trace.
    const start = ((row + 31) % n) * m;
    let banned = -1;
    for (let j = 0; j < m; j++) {
      if (j === a % m || j === b % m) continue;
      if (banned < 0 || costs[start + j] < costs[banned]) banned = start + j;
    }
    edits.push(
      ["lock", a], ["lock", b], ["ban", banned], ["lock", c], ["unlock", a],
      ["restore", banned], ["lock", d], ["unlock", b], ["unlock", c], ["unlock", d],
    );
  }
  return edits;
}

// Reconstruct a dual from the submitted plan alone. If i chose k, then
// u[i] = cost[i,k] - price[k]. Relax price[j] <= cost[i,j] - u[i] on
// every permitted edge. Nonpositive prices with zero on all unused slots
// make the dual sum equal to the cost. A negative cycle prevents convergence.
export function checkDecision({ tasks, slots, costs }, locks, banned, { pairs, cost }) {
  const n = tasks.length, m = slots.length;
  assert.equal(pairs.length, n);
  const chosen = new Int32Array(n).fill(-1), used = new Uint8Array(m);
  let total = 0;
  for (const p of pairs) {
    const i = Number(p.task), j = Number(p.slot), edge = i * m + j;
    assert(tasks[i] === p.task && slots[j] === p.slot);
    assert(chosen[i] === -1 && used[j] === 0);
    assert(edge !== banned && (!locks.has(i) || locks.get(i) === j));
    assert.equal(p.cost, costs[edge]);
    chosen[i] = j;
    used[j] = 1;
    total += p.cost;
  }
  assert.equal(total, cost);
  const price = new Float64Array(m);
  for (let pass = 0; ; pass++) {
    assert(pass < m, "Improving cycle");
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (locks.has(i)) continue; // Only the tight chosen edge is permitted.
      const k = chosen[i], u = costs[i * m + k] - price[k];
      for (let j = 0; j < m; j++) {
        const edge = i * m + j;
        if (edge !== banned && price[j] > costs[edge] - u) {
          price[j] = costs[edge] - u;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  for (let j = 0; j < m; j++) if (!used[j]) assert.equal(price[j], 0, "Improving path to a spare");
  return total;
}

export function compareDecisions(work) {
  const { tasks, slots, costs } = work;
  const m = slots.length, edits = trace(tasks.length, m, costs);
  const locks = new Map();
  let banned = -1;
  function build(fixLocks) {
    const plan = assignment({
      tasks, slots,
      cost(task, slot) {
        const i = Number(task), j = Number(slot), edge = i * m + j;
        if (fixLocks && locks.has(i) && locks.get(i) !== j) return null;
        return edge === banned ? null : costs[edge];
      },
    });
    if (!fixLocks) {
      for (const [i, j] of locks) assert.equal(plan.lock(tasks[i], slots[j]).status, "optimal");
    }
    return plan;
  }

  const lp = work.highs((model, edit) => {
    if (!edit) return;
    const [op, edge] = edit;
    model.changeColBounds(edge, op === "lock" ? 1 : 0, op === "ban" ? 0 : 1);
  });
  let live = build(false);
  const methods = {
    live([op, edge]) {
      const task = tasks[Math.floor(edge / m)];
      if (op === "lock") return live.lock(task, slots[edge % m]);
      if (op === "unlock") return live.unlock(task);
      live = build(false);
      return live.solve();
    },
    rebuild: () => build(true).solve(),
    highs: (edit) => lp.solve(edit),
  };
  const order = Object.keys(methods);
  const samples = [];
  try {
    const base = checkDecision(work, locks, banned, live.solve());
    assert.equal(checkDecision(work, locks, banned, lp.solve(null)), base);
    // Warm up with five complete episodes. Rotate who pays for going first.
    for (let step = -50; step < edits.length; step++) {
      const edit = edits[step < 0 ? step + 50 : step];
      const [op, edge] = edit;
      const row = Math.floor(edge / m);
      if (op === "lock") locks.set(row, edge % m);
      else if (op === "unlock") assert(locks.delete(row));
      else banned = op === "ban" ? edge : -1;
      let expected;
      for (const method of order) {
        const start = performance.now();
        const plan = methods[method](edit);
        const solved = performance.now();
        const cost = checkDecision(work, locks, banned, plan);
        const end = performance.now();
        if (step >= 0) samples.push({ step, op, edge, method, cost, ms: end - start, check: end - solved });
        if (expected !== undefined) assert.equal(cost, expected, `${method} at edit ${step}`);
        expected = cost;
      }
      if ((step + 1) % 10 === 0) assert.equal(expected, base);
      order.push(order.shift());
    }
  } finally {
    lp.dispose();
  }
  assert.equal(samples.length, 3000);
  console.log("1,000 edits, 48 × 64 assignment. Milliseconds including independent optimality checks.");
  const rows = [];
  for (const method of Object.keys(methods)) {
    const all = samples.filter((x) => x.method === method);
    const structural = (x) => x.op === "ban" || x.op === "restore";
    const quantile = (xs, p) => xs.sort((a, b) => a - b)[Math.ceil(p * xs.length) - 1].toFixed(4);
    const p95 = (xs) => quantile(xs.map((s) => s.ms), 0.95);
    rows.push({
      method, total: all.reduce((sum, s) => sum + s.ms, 0).toFixed(2),
      p50: quantile(all.map((s) => s.ms), 0.5), p95: p95(all),
      max: quantile(all.map((s) => s.ms), 1), "check p95": quantile(all.map((s) => s.check), 0.95),
      "lock/unlock p95": p95(all.filter((x) => !structural(x))), "eligibility p95": p95(all.filter(structural)),
    });
  }
  console.table(rows);
  if (process.argv.includes("--samples")) console.log(JSON.stringify(samples));
}
