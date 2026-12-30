// Run after npm run build. Uses only the project's checked-in NYC TLC extract.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { assignment } from "../dist/assignment.js";

const fixture = new URL("../../web/public/taxi/points.json", import.meta.url);
const { riders, cabs, miles_per_unit } = JSON.parse(readFileSync(fixture, "utf8"));
const tasks = riders.map((_, i) => String(i));
const slots = cabs.map((_, i) => String(i));
const n = tasks.length,
  m = slots.length;
const q = 10,
  first = 101;
function cost(i, j) {
  const dx = riders[i][0] - cabs[j][0],
    dy = riders[i][1] - cabs[j][1];
  return Math.round(Math.hypot(dx, dy) * miles_per_unit * 5280);
}

// Independent bound for *every* forced slot of q, using the submitted pairs,
// not the SDK's internal potentials, graph or search. Tightness of a pair
// i -> k requires the slot price at k to be at least price[j]+c[i,k]-c[i,j]
// for every j. Propagate these inequalities from q's original slot with
// Bellman-Ford, then price all rows directly against every edge. Any matching
// achieving this dual bound is optimal, including if it differs from the seed.
function bounds(seed) {
  const costs = tasks.map((task) => Float64Array.from(slots, (slot) => cost(task, slot)));
  const chosen = new Map(seed.pairs.map((p) => [Number(p.task), Number(p.slot)]));
  const used = new Set(chosen.values());
  const price = new Float64Array(m).fill(-Infinity);
  price[chosen.get(q)] = 0;
  for (let sweep = 0; ; sweep++) {
    assert(sweep <= m, "Price inequalities did not converge");
    let changed = false;
    for (let i = 0; i < n; i++)
      if (i !== q) {
        const k = chosen.get(i),
          row = costs[i];
        let value = price[k];
        for (let j = 0; j < m; j++) value = Math.max(value, price[j] + row[k] - row[j]);
        if (value > price[k]) {
          price[k] = value;
          changed = true;
        }
      }
    const top = Math.max(...price);
    for (let j = 0; j < m; j++)
      if (!used.has(j) && price[j] < top) {
        price[j] = top;
        changed = true;
      }
    if (!changed) break;
  }
  const top = Math.max(...price);
  for (let j = 0; j < m; j++) {
    price[j] -= top;
    assert(Number.isSafeInteger(price[j]) && price[j] <= 0);
  }
  let common = price.reduce((sum, p) => sum + p, 0);
  for (let i = 0; i < n; i++)
    if (i !== q) {
      let best = Infinity;
      for (let j = 0; j < m; j++) best = Math.min(best, costs[i][j] - price[j]);
      common += best;
    }
  const forced = slots.map((_, j) => common + costs[q][j] - price[j]);
  const unconstrained = Math.min(...forced);
  return function verify(plan, slot) {
    assert.equal(plan.status, "optimal");
    assert.equal(plan.pairs.length, n);
    const taken = new Set();
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const pair = plan.pairs[i],
        j = Number(pair.slot);
      assert.equal(pair.task, tasks[i]);
      assert.equal(pair.slot, slots[j]);
      assert(!taken.has(j));
      taken.add(j);
      if (i === q && slot !== undefined) assert.equal(j, slot);
      assert.equal(pair.cost, costs[i][j]);
      sum += pair.cost;
    }
    assert.equal(sum, plan.cost);
    assert.equal(sum, slot === undefined ? unconstrained : forced[slot]);
  };
}

console.log(`Node ${process.version} on ${cpus()[0]?.model} (${process.arch})`);
console.log(`NYC TLC snapshot, ${n} riders × ${m} cabs, ${n * m} candidate pairs.`);
console.log("Straight-line distance rounded to feet per edge. The Rust GPU demo uses unrounded distances.");
console.log(
  "Includes witness creation and SDK verification. Excludes file I/O, external checks and rendering.",
);
console.log(
  "Fresh plans price every pair. First preview has no cached paths. Repeats vary the cab for the same rider.",
);
const fresh = [],
  firstQuery = [],
  repeats = [];
let verify;
for (let trial = -1; trial < 9; trial++) {
  const t = performance.now();
  const plan = assignment({ tasks, slots, cost });
  const base = plan.solve();
  const built = performance.now();
  const preview = plan.preview(tasks[q], slots[first]);
  const ready = performance.now();
  if (trial >= 0) {
    fresh.push(built - t);
    firstQuery.push(ready - built);
  } else {
    verify = bounds(base);
    console.log(`Base ${base.cost} ft. Requiring rider ${q} → cab ${first} yields ${preview.cost} ft.`);
  }
  verify(base);
  verify(preview, first);
  for (let j = 0; j < 100; j++) {
    const start = performance.now();
    const answer = plan.preview(tasks[q], slots[j]);
    const elapsed = performance.now() - start;
    if (trial >= 0) repeats.push(elapsed);
    verify(answer, j);
  }
  assert.equal(plan.solve(), base, "Preview changed the committed plan");
}

console.log(
  "One warmup round excluded. Every timed result checked against an independent integer dual bound.",
);
console.table(
  Object.entries({ fresh, firstQuery, repeats }).map(([phase, times]) => {
    times.sort((a, b) => a - b);
    const q = (f) => times[Math.ceil(f * times.length) - 1].toFixed(4);
    return { phase, samples: times.length, "p50 ms": q(0.5), "p95 ms": q(0.95) };
  }),
);
