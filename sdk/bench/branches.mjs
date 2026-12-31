// End-to-end local decisions. Run with npm run bench:branches from sdk/.
import assert from "node:assert/strict";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { allocation, assignment } from "sundial-live";
import { checkDecision } from "./decisions.mjs";

const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const stats = (name, values) => {
  const xs = values.slice().sort((a, b) => a - b);
  const pct = (p) => xs[Math.ceil(p * xs.length) - 1].toFixed(4);
  console.log(name, "count", xs.length, "ms p50 / p95", pct(.5), pct(.95),
    "total ms", xs.reduce((sum, ms) => sum + ms, 0).toFixed(2));
};
console.log(process.version, cpus()[0]?.model, process.arch);

// Force the *same* pairing in two ways, keeping the base untouched. The
// independent checker reconstructs a tight bound from the returned assignment.
function branches() {
  const tasks = seq(96, String), slots = seq(128, String);
  let seed = 175;
  const costs = seq(tasks.length * slots.length, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % 1001 - 500;
  });
  const cost = (i, j) => costs[Number(i) * slots.length + Number(j)];
  const start = performance.now();
  const base = assignment({ tasks, slots, cost }), original = base.solve();
  console.log("96 × 128 initial build ms", (performance.now() - start).toFixed(3));
  const samples = { fork: [], rebuild: [] };
  for (let step = -20; step < 1000; step++) {
    const i = (step + 1000) % tasks.length;
    const j = ((step + 1000) * 43 + Math.floor((step + 1000) / tasks.length)) % slots.length;
    const fixed = new Map([[i, j]]);
    let expected;
    for (const mode of step % 2 ? ["fork", "rebuild"] : ["rebuild", "fork"]) {
      const t = performance.now();
      const plan = mode === "fork"
        ? base.fork().lock(tasks[i], slots[j])
        : assignment({ tasks, slots, cost: (a, b) => a === tasks[i] && b !== slots[j] ? null : cost(a, b) }).solve();
      const total = checkDecision({ tasks, slots, costs }, fixed, -1, plan);
      const ms = performance.now() - t;
      if (expected !== undefined) assert.equal(total, expected);
      expected = total;
      if (step >= 0) samples[mode].push(ms);
    }
    assert.equal(base.solve(), original);
    assert.equal(base.locks().size, 0);
  }
  for (const key of Object.keys(samples)) stats(key, samples[key]);
}

// Each home post costs 0, any displacement costs 1. Forcing an occupied
// slot costs exactly 2 (swap), and forcing a spare costs exactly 1.
function alternatives() {
  const tasks = seq(64, String), slots = seq(10000, String);
  const start = performance.now();
  const base = assignment({ tasks, slots, cost: (a, b) => Number(a !== b) });
  console.log("64 × 10,000 initial build ms", (performance.now() - start).toFixed(3));
  const times = [];
  for (let i = -5; i < 50; i++) {
    const q = (i + 64) % 64;
    const t = performance.now();
    const plan = base.fork(), offers = plan.prices(tasks[q]);
    const selected = plan.preview(tasks[q], slots[10]);
    const ms = performance.now() - t;
    assert.equal(offers.length, slots.length);
    for (const [j, choice] of offers.entries()) {
      assert.equal(choice.slot, slots[j]);
      assert.equal(choice.cost, j === q ? 0 : j < tasks.length ? 2 : 1);
    }
    assert.equal(selected.cost, offers[10].cost);
    if (i >= 0) times.push(ms);
  }
  stats("10,000 complete-plan prices and one witness", times);
}

// 10,000 recipients, 16 units each. There are exactly 100 increments
// of each value from 1600 down to 1. A closed form checks every lookup.
function budgets() {
  const items = seq(10000, (i) => ({ id: String(i), gains: seq(16, (j) => 1600 - (i % 100) - j * 100) }));
  const t = performance.now();
  const farm = allocation(items);
  const built = performance.now();
  farm.valueAt(0);
  const indexed = performance.now();
  console.log("10,000 recipients, build / index ms", (built - t).toFixed(3), (indexed - built).toFixed(3));
  const budgets = seq(100000, (i) => (7919 * i) % 160001);
  const values = new Float64Array(budgets.length), minimum = new Float64Array(budgets.length);
  const begin = performance.now();
  for (const [i, amount] of budgets.entries()) values[i] = farm.valueAt(amount);
  const priced = performance.now();
  for (let i = 0; i < values.length; i++) minimum[i] = farm.minBudget(values[i]);
  const finished = performance.now();
  for (const [i, amount] of budgets.entries()) {
    const k = Math.floor(amount / 100);
    assert.equal(values[i], 100 * k * (3201 - k) / 2 + (amount % 100) * (1600 - k));
    assert.equal(minimum[i], amount);
  }
  console.log("100,000 queries each, total ms valueAt / minBudget",
    (priced - begin).toFixed(3), (finished - priced).toFixed(3));
  const times = [];
  for (const amount of budgets.slice(0, 100)) {
    const t = performance.now();
    const plan = farm.solve(amount);
    times.push(performance.now() - t);
    assert.equal(plan.value, farm.valueAt(amount));
  }
  stats("10,000 checked amounts", times);
}

branches();
alternatives();
budgets();
