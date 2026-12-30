// Run from sdk/ after npm run build. Every trial starts from the same rota.
import assert from "node:assert/strict";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { assignment } from "../dist/assignment.js";
import { roster, scenarios } from "./roster.mjs";

// An independent oracle specific to these fixtures. Worker i initially covers
// post i and every off-diagonal premium is positive. A repair is one chain
// ending at a reserve, since any separate reassignment can only add cost.
function reference({ costs, closed, slots }, absent, cap) {
  const n = costs.length,
    m = slots.length;
  const allowed = slots.map(Number).filter((j) => j !== absent && !closed.includes(j));
  const stride = n + 1; // cents first, then number of other posts moved
  const price = (i, j) => (costs[i][j] - costs[i][i]) * stride;
  const best = Array(m).fill(Infinity);
  if (cap <= 2) {
    // Directly enumerate every chain for the three small limits.
    function visit(i, path, premium) {
      for (const j of allowed) {
        if (costs[i][j] === null || path.includes(j)) continue;
        const first = path[0] ?? j;
        const total = premium + price(i, j);
        if (j >= n) best[first] = Math.min(best[first], total + path.length);
        else if (path.length < cap) visit(j, [...path, j], total);
      }
    }
    visit(absent, [], 0);
  } else {
    // No limit. A reverse shortest path search from all reserves prices
    // freeing every occupied worker without using the SDK's layered tables.
    assert.equal(cap, n - 1);
    const dist = slots.map((_, j) => (j < n ? Infinity : 0));
    const pending = new Set(allowed);
    while (pending.size) {
      let j = -1;
      for (const t of pending) if (j < 0 || dist[t] < dist[j]) j = t;
      if (!Number.isFinite(dist[j])) break;
      pending.delete(j);
      for (const i of pending)
        if (i < n && costs[i][j] !== null) {
          dist[i] = Math.min(dist[i], price(i, j) + 1 + dist[j]);
        }
    }
    for (const j of allowed)
      if (costs[absent][j] !== null) {
        best[j] = price(absent, j) + dist[j];
      }
  }
  return allowed
    .filter((j) => Number.isFinite(best[j]))
    .sort((a, b) => best[a] - best[b] || a - b)
    .map((j) => [String(j), Math.floor(best[j] / stride), best[j] % stride]);
}

function validate(data, published, q, cap, options) {
  assert.deepEqual(
    options.map((o) => [o.slot, o.extraCost, o.moves.length]),
    reference(data, q, cap),
  );
  for (const o of options) {
    assert.equal(o.pairs.length, data.tasks.length);
    assert.equal(o.pairs[q].slot, o.slot);
    const used = new Set(),
      moved = new Set();
    let total = 0;
    for (const [i, { task, slot, cost }] of o.pairs.entries()) {
      assert.equal(task, data.tasks[i]);
      assert(!used.has(slot) && slot !== String(q));
      assert.equal(cost, data.cost(task, slot));
      assert(Number.isSafeInteger(cost));
      used.add(slot);
      total += cost;
      if (task !== slot && i !== q) {
        assert(!data.closed.includes(i));
        moved.add(task);
      }
    }
    assert.equal(total, o.cost);
    assert.equal(total - published.cost, o.extraCost);
    assert(moved.size <= cap);
    let worker = o.slot;
    for (const { task, from, to } of o.moves) {
      assert(moved.delete(task));
      assert.equal(task, worker);
      assert.equal(from, worker);
      assert.equal(to, o.pairs[Number(task)].slot);
      worker = to;
    }
    assert.equal(moved.size, 0);
    assert(Number(worker) >= data.tasks.length);
  }
}

function benchmark(scenario) {
  const data = roster(scenario);
  const { tasks, closed, costs } = data;
  const open = tasks.map(Number).filter((i) => !closed.includes(i));
  const caps = [0, 1, 2, tasks.length - 1];
  const plan = assignment(data);
  for (const i of closed) assert.equal(plan.lock(String(i), String(i)).status, "optimal");
  const published = plan.solve();
  assert.equal(published.status, "optimal");
  for (const { task, slot } of published.pairs) assert.equal(task, slot);
  for (let i = 0; i < costs.length; i++) {
    assert(costs[i].every((c, j) => c === null || j === i || c > costs[i][i]));
  }
  const pairs = costs.flat().filter((c) => c !== null).length;
  console.log(
    `${scenario.name}: ${data.slots.length} workers, ${pairs} eligible pairs, ${published.cost} cents published.`,
  );
  for (const q of open) for (const k of caps) plan.cover(String(q), k);
  return caps.map((k) => {
    const times = [];
    let covered = 0,
      names = 0,
      premium = 0;
    for (let pass = 0; pass < 5; pass++) {
      for (const q of open) {
        const task = String(q);
        const start = performance.now();
        const options = plan.cover(task, k);
        times.push(performance.now() - start);
        validate(data, published, q, k, options);
        assert.equal(plan.solve(), published);
        if (pass > 0) continue;
        if (options.length) {
          covered++;
          names += options.length;
          premium += options[0].extraCost;
        }
        if (scenario.name === "Balanced" && q === 1) {
          const choices = options.map((o) => ({
            chain: [o.slot, ...o.moves.map((move) => move.to)].join(" → "),
            extraCents: o.extraCost,
            totalCents: o.cost,
          }));
          console.log(`  Post 1, k=${k}:`, choices);
        }
      }
    }
    times.sort((a, b) => a - b);
    const quantile = (p) => times[Math.ceil(p * times.length) - 1].toFixed(4);
    return {
      staffing: scenario.name,
      moves: k === tasks.length - 1 ? "all" : k,
      covered: `${covered}/${open.length}`,
      names,
      "mean names": (names / open.length).toFixed(2),
      "mean best $": covered ? (premium / (100 * covered)).toFixed(2) : "—",
      "p50 ms": quantile(0.5),
      "p95 ms": quantile(0.95),
    };
  });
}

console.log(`Node ${process.version} on ${cpus()[0]?.model} (${process.arch})`);
console.log(
  "One absence at a time, 72 simultaneous posts, six pinned. One warmup pass then 5 × 66 queries per limit.",
);
console.log("Times include all witnesses and SDK checks. Setup, external validation and display excluded.");
console.log("Names count replacement choices across calls. Mean best premium only includes covered calls.");
console.table(scenarios.flatMap(benchmark));
