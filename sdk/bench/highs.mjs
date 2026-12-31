// A local general-purpose CPU baseline using persistent HiGHS/Wasm models.
// These two network LPs have integral vertices. No MIP search or rounding
// heuristic is needed. Check integrality before translating the primal vector.
import assert from "node:assert/strict";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import loadHighs from "highs";
import { allocation, assignment } from "../dist/index.js";
import { compareDecisions } from "./decisions.mjs";

const start = performance.now();
const highs = await loadHighs();
console.log(`Node ${process.version} on ${cpus()[0]?.model} (${process.arch})`);
console.log(
  `HiGHS ${highs.version.string} Wasm load ${(performance.now() - start).toFixed(2)} ms, excluded from solves`,
);
console.log("HiGHS uses persistent simplex with presolve off. Both LPs admit integral vertices.");
console.log("First two comparisons: fresh = construct and solve. Edits = change bounds on the same model and solve.");
console.log("Both include plan extraction. Excludes generated fixtures, external checks, disposal and UI.");
console.log("Milliseconds, p50/p95 over 15 fresh models and 100 edits after 5 warmups each.");

const sequence = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const vector = (n, value) => new Float64Array(n).fill(value);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
function integer(value) {
  const nearest = Math.round(value);
  if (Math.abs(value - nearest) > 1e-7 || !Number.isSafeInteger(nearest)) {
    throw new Error("Expected an integral HiGHS solution");
  }
  return nearest || 0;
}

function binary(value) {
  const bit = integer(value);
  if (bit !== 0 && bit !== 1) throw new Error("Expected a 0/1 HiGHS primal variable");
  return bit;
}

function persistent(input, change, extract) {
  const model = highs.createModel(input);
  // Disabling presolve reduced setup time on both fixtures in development.
  model.options.set({ output_flag: false, solver: "simplex", presolve: "off" });
  return {
    solve(edit) {
      change(model, edit);
      model.run();
      assert.equal(model.getModelStatus(), highs.constants.modelStatus.optimal);
      return extract(model.getSolution().colValue, integer(model.getObjectiveValue()));
    },
    dispose: () => model.dispose(),
  };
}

function budgetCase(n, width) {
  const rows = sequence(n, (i) => ({
    id: String(i),
    gains: sequence(width, (j) => ((i * 31) % 191) - j * 6),
  }));
  const m = n * width,
    first = m / 2;
  return {
    name: `Allocation, ${n} recipients × ${width} units (${m} LP columns), exact budget changes`,
    first,
    edit: (i) => first + ((i * 17) % 401) - 200,
    sdk: () => allocation(rows),
    highs() {
      // One variable per marginal unit. Nonincreasing gains permit choosing
      // the first k units for any row with k selected, even in a tie.
      let previous = first;
      return persistent(
        {
          numRows: 1,
          numCols: m,
          sense: highs.constants.objectiveSense.maximize,
          rowLower: [first],
          rowUpper: [first],
          colLower: vector(m, 0),
          colUpper: vector(m, 1),
          colCost: rows.flatMap((r) => r.gains),
          matrix: {
            format: "csc",
            numRows: 1,
            numCols: m,
            starts: Int32Array.from({ length: m + 1 }, (_, i) => i),
            indices: new Int32Array(m),
            values: vector(m, 1),
          },
        },
        (model, b) => {
          if (b !== previous) model.changeRowBounds(0, b, b);
          previous = b;
        },
        (x, value) => {
          const amounts = Array(n).fill(0);
          for (let j = 0; j < m; j++) amounts[Math.floor(j / width)] += binary(x[j]);
          return { value, amounts };
        },
      );
    },
    check({ value, amounts }, budget) {
      assert.equal(amounts.length, n);
      assert.equal(sum(amounts), budget);
      assert(amounts.every((a) => Number.isInteger(a) && a >= 0 && a <= width));
      assert.equal(value, sum(rows.map((r, i) => sum(r.gains.slice(0, amounts[i])))));
      return value;
    },
  };
}

function assignmentCase(n, m) {
  const tasks = sequence(n, String),
    slots = sequence(m, String);
  let seed = 187;
  const costs = sequence(n * m, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % 997;
  });
  const cost = (t, s) => costs[Number(t) * m + Number(s)];
  return {
    tasks, slots, costs,
    name: `Assignment, ${n} tasks × ${m} slots (${n * m} LP columns), replace task 0's lock`,
    first: null,
    edit: (i) => (i * 17) % m,
    sdk() {
      const plan = assignment({ tasks, slots, cost });
      return { solve: (slot) => (slot === null ? plan.solve() : plan.lock(tasks[0], slots[slot])) };
    },
    highs(change) {
      let old = null;
      // Each edge contributes 1 to a task equality and a slot capacity.
      const indices = new Int32Array(2 * n * m);
      for (let j = 0; j < n * m; j++) {
        indices[2 * j] = Math.floor(j / m);
        indices[2 * j + 1] = n + (j % m);
      }
      return persistent(
        {
          numRows: n + m,
          numCols: n * m,
          colCost: costs,
          rowLower: vector(n + m, 0).fill(1, 0, n),
          rowUpper: vector(n + m, 1),
          colLower: vector(n * m, 0),
          colUpper: vector(n * m, 1),
          matrix: {
            format: "csc",
            numRows: n + m,
            numCols: n * m,
            starts: Int32Array.from({ length: n * m + 1 }, (_, j) => 2 * j),
            indices,
            values: vector(indices.length, 1),
          },
        },
        change ?? ((model, slot) => {
          if (old !== null) model.changeColBounds(old, 0, 1);
          if (slot !== null) model.changeColBounds(slot, 1, 1);
          old = slot;
        }),
        (x, objective) => {
          const pairs = [];
          for (let j = 0; j < x.length; j++)
            if (binary(x[j]) === 1) {
              pairs.push({ task: tasks[Math.floor(j / m)], slot: slots[j % m], cost: costs[j] });
            }
          return { cost: objective, pairs };
        },
      );
    },
    check(result, forced) {
      assert.equal(result.pairs.length, n);
      assert.deepEqual(new Set(result.pairs.map((p) => p.task)), new Set(tasks));
      assert.equal(new Set(result.pairs.map((p) => p.slot)).size, n);
      for (const p of result.pairs) {
        assert(slots.includes(p.slot));
        assert.equal(p.cost, cost(p.task, p.slot));
      }
      if (forced !== null) assert.equal(result.pairs.find((p) => p.task === tasks[0]).slot, slots[forced]);
      assert.equal(result.cost, sum(result.pairs.map((p) => p.cost)));
      return result.cost;
    },
  };
}

function compare(work) {
  console.log(work.name);
  const rows = [];
  const report = (phase, times) => {
    const stats = { phase };
    for (const key of ["sdk", "highs"]) {
      const xs = times[key].sort((a, b) => a - b);
      const q = (f) => xs[Math.ceil(f * xs.length) - 1].toFixed(4);
      stats[key] = q(0.5) + " / " + q(0.95);
    }
    rows.push(stats);
  };
  const active = {};
  function measure(times, edit, fresh, i) {
    let expected;
    for (const key of i % 2 ? ["sdk", "highs"] : ["highs", "sdk"]) {
      const t = performance.now();
      if (fresh) active[key] = work[key]();
      const result = active[key].solve(edit);
      const elapsed = performance.now() - t;
      if (i >= 0) times[key].push(elapsed);
      const value = work.check(result, edit);
      if (expected !== undefined) assert.equal(value, expected);
      expected = value;
    }
  }
  const fresh = { sdk: [], highs: [] },
    edits = { sdk: [], highs: [] };
  try {
    for (let i = -5; i < 15; i++) {
      active.highs?.dispose();
      measure(fresh, work.first, true, i);
    }
    for (let i = -5; i < 100; i++) measure(edits, work.edit(i + 5), false, i);
  } finally {
    active.highs?.dispose();
  }
  report("fresh", fresh);
  report("edits", edits);
  console.table(rows);
}

compare(budgetCase(1024, 16));
compare(assignmentCase(48, 64));
compareDecisions(process.argv.includes("--large") ? assignmentCase(192, 256) : assignmentCase(48, 64));
