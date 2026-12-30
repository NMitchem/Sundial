// Research question: how much does a native port buy compared with sharing
// the same reverse search across *all* potential single absences?
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, cpus } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { roster, scenarios } from "./roster.mjs";
import { assignment } from "sundial-live";

function price(edges, n, width, moves) {
  let prev = new Int32Array(width).fill(-1, 0, n);
  let next = prev.slice();
  for (let k = 0; k <= moves; k++) {
    for (let i = 0; i < n; i++) {
      let best = -1;
      for (let j = 0; j < width; j++) {
        const step = edges[i * width + j],
          rest = prev[j];
        if (step >= 0 && rest >= 0) {
          const cost = step + rest;
          if (best < 0 || cost < best) best = cost;
        }
      }
      next[i] = best;
    }
    const swap = prev;
    prev = next;
    next = swap;
  }
  return prev;
}

const folder = mkdtempSync(join(tmpdir(), "sundial-standby-"));
const binary = join(folder, "standby");
const rounds = 300;
const percentile = (xs, f) => (xs.sort((a, b) => a - b)[Math.ceil(xs.length * f) - 1] / 1000).toFixed(2);
const stats = (xs) => percentile(xs, 0.5) + " / " + percentile(xs, 0.95);
console.log(process.version, cpus()[0].model, execFileSync("rustc", ["-V"], { encoding: "utf8" }).trim());
console.log("All absences, costs only. Microseconds p50 / p95. 25 warm-ups, 300 batches.");
try {
  execFileSync("rustc", [
    "-O",
    "--edition=2021",
    fileURLToPath(new URL("standby.rs", import.meta.url)),
    "-o",
    binary,
  ]);
  // Compare the same wire format on fresh processes, leaving compilation
  // outside the timed region. The Node child contains only the JS kernel.
  const once = `
    import { readFileSync } from "node:fs";
    ${price.toString()}
    const [n,width,moves,rounds,...values] = readFileSync(0,"utf8").trim().split(" ").map(Number);
    const edges = Int32Array.from(values);
    if (edges.length !== n*width || !edges.every(x=>x>=-1 && x<=2147483647/n)) throw Error("Bad fixture");
    console.log(JSON.stringify([...price(edges,n,width,moves)]));
  `;
  const nodeFile = join(folder, "once.mjs");
  writeFileSync(nodeFile, once);
  const python = fileURLToPath(new URL("standby.py", import.meta.url));
  const results = [];
  for (const scenario of scenarios) {
    const model = roster(scenario);
    const { tasks, slots, costs, closed } = model,
      n = tasks.length,
      width = slots.length;
    const plan = assignment(model);
    for (const i of closed) plan.lock(String(i), String(i));
    const base = plan.solve();
    assert(base.pairs.every((p) => p.task === p.slot));
    const edges = Int32Array.from(
      costs.flatMap((row, i) =>
        row.map((value, j) => {
          if (closed.includes(i) || value === null || i === j) return -1;
          assert(value >= row[i] && value - row[i] <= 2147483647 / n);
          return value - row[i];
        }),
      ),
    );
    for (const moves of [0, 1, 2, 8]) {
      const input = [n, width, moves, rounds, ...edges].join(" ");
      const [native, expected] = execFileSync(binary, [], { input, encoding: "utf8" })
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      if (moves === 1 && scenario.name === "Balanced") {
        const input = [n, width, moves, 0, ...edges].join(" ");
        const commands = [
          [process.execPath, [nodeFile]],
          [binary, []],
          ["python3", [python]],
        ];
        const times = commands.map(() => []);
        for (let i = 0; i < 21; i++)
          for (let k = 0; k < 3; k++) {
            const j = (k + i) % 3;
            const [cmd, args] = commands[j];
            const start = process.hrtime.bigint();
            const output = execFileSync(cmd, args, { input, encoding: "utf8" });
            times[j].push(Number(process.hrtime.bigint() - start));
            assert.deepEqual(JSON.parse(output), expected);
          }
        console.log(
          "Balanced 1 move, fresh process including I/O, µs p50 / p95, 21 runs. Node",
          stats(times[0]),
          "Rust",
          stats(times[1]),
          "Python",
          stats(times[2]),
        );
        const [pyTimes, pyResult] = execFileSync("python3", [python], {
          input: [n, width, moves, rounds, ...edges].join(" "),
          encoding: "utf8",
        })
          .trim()
          .split("\n")
          .map((s) => JSON.parse(s));
        assert.deepEqual(pyResult, expected);
        console.log(
          execFileSync("python3", ["--version"], { encoding: "utf8" }).trim(),
          "warm µs p50 / p95",
          stats(pyTimes),
        );
      }
      const samples = [];
      for (let rep = -25; rep < rounds; rep++) {
        const start = process.hrtime.bigint();
        const amounts = price(edges, n, width, moves);
        const ns = Number(process.hrtime.bigint() - start);
        if (rep >= 0) samples.push(ns);
        assert.deepEqual([...amounts], expected);
      }
      for (let i = 0; i < n; i++)
        if (!closed.includes(i)) {
          const offers = plan.cover(tasks[i], moves);
          assert.equal(offers[0]?.extraCost ?? -1, expected[i]);
        }
      results.push({ model: scenario.name, moves, js: stats(samples), rust: stats(native) });
    }
  }
  console.table(results);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
