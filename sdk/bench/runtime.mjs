// Run after npm run build. Measure the cost an agent pays to invoke a tool,
// including process startup and JSON, separately from compiling its sources.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, release, tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const tsc = require.resolve("typescript/bin/tsc");
const node = process.execPath;
const rustVersion = execFileSync("rustc", ["-V"], { encoding: "utf8" }).trim();
const quantile = (xs, p) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * p) - 1];
const median = (xs) => quantile(xs, 0.5);
console.log(
  `Started ${new Date().toISOString()} · ${cpus()[0]?.model} · ${process.platform} ${release()} ${process.arch}`,
);
console.log(
  `Node ${process.version} · TypeScript ${require("typescript/package.json").version} · ${rustVersion}`,
);

function builds() {
  const temp = mkdtempSync(join(tmpdir(), "sundial-builds-"));
  const sdk = [],
    native = [];
  function compile(command, args) {
    const t = performance.now();
    execFileSync(command, args, { cwd, stdio: "inherit" });
    return performance.now() - t;
  }
  try {
    for (let i = 0; i < 5; i++) {
      sdk.push(compile(node, [tsc, "-p", "tsconfig.json", "--outDir", join(temp, "sdk-" + i)]));
      native.push(
        compile("rustc", ["--edition=2021", "-O", "bench/standby.rs", "-o", join(temp, "standby-" + i)]),
      );
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  console.log(
    "5 clean output paths each, wall ms. OS caches retained. Excludes install, CLI copy, npm scripts and tests.",
  );
  console.log(
    "The Rust reference compiles just the standalone cost kernel and its harness, not a native SDK.",
  );
  console.table(
    [
      ["tsc, SDK JS + declarations", sdk],
      ["rustc -O, standby.rs", native],
    ].map(([scope, times]) => ({
      scope,
      "p50 ms": median(times).toFixed(2),
      "all five ms": times.map((t) => t.toFixed(2)).join(", "),
    })),
  );
}

const model = {
  kind: "assignment",
  tasks: ["Door", "Desk"],
  slots: ["Jo", "Alex", "Bea"],
  costs: [
    [100, 120, null],
    [null, 90, 95],
  ],
};
const query = { op: "cover", task: "Door", maxMoves: 1 };
const request = (n, detail) =>
  JSON.stringify({ version: 1, model, queries: Array(n).fill(query), detail }) + "\n";
const direct = `
  import { assignment } from "./dist/index.js";
  const { tasks, slots, costs } = ${JSON.stringify(model)};
  const plan = assignment({ tasks, slots, cost: (t, s) => costs[tasks.indexOf(t)][slots.indexOf(s)] });
  console.log(JSON.stringify({ version: 1, ok: true, detail: "full", results: [plan.cover("Door", 1)] }));
`;

function check(raw, lines, perLine) {
  const replies = raw.trimEnd().split("\n");
  assert.equal(replies.length, lines);
  for (const line of replies) {
    const response = JSON.parse(line);
    assert.equal(response.ok, true, line.slice(0, 300));
    assert.equal(response.results.length, perLine);
    for (const offers of response.results) {
      assert.equal(offers.length, 1);
      const [r] = offers;
      assert.equal(r.verified, true);
      assert.equal(r.slot, "Alex");
      assert.equal(r.cost, 215);
      assert.equal(r.extraCost, 25);
      if (response.detail === "summary") assert(!("pairs" in r));
      else
        assert.deepEqual(
          r.pairs.map((p) => p.slot),
          ["Alex", "Bea"],
        );
      assert.deepEqual(r.moves, [{ task: "Desk", from: "Alex", to: "Bea" }]);
    }
  }
}

// Send only one line at a time. Receive its full reply before writing another.
// Buffer parsing and answer checks until after the measured child exits.
function run(args, line, lines) {
  return new Promise((resolve, reject) => {
    const t = performance.now();
    const child = spawn(node, args, { cwd, timeout: 15000, stdio: ["pipe", "pipe", "inherit"] });
    let remaining = lines,
      first,
      output = "";
    function send() {
      if (--remaining) child.stdin.write(line);
      else child.stdin.end(line);
    }
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (chunk.includes("\n")) {
        first ??= performance.now() - t;
        if (remaining > 0) send();
      }
    });
    child.on("close", (code, signal) => {
      const ms = performance.now() - t;
      if (code !== 0 || remaining || first === undefined) {
        reject(new Error(`Child ended with code ${code}, signal ${signal}, ${remaining} unsent`));
      } else resolve({ ms, first, output });
    });
    send();
  });
}

const cli = ["dist/cli.js"];
const cases = [
  ["SDK, inline Node", ["--input-type=module", "--eval", direct], "", 1, 1],
  ["CLI, one request", cli, request(1), 1, 1],
  ["CLI, sequential", cli, request(1), 200, 1],
  ["CLI, reuse model", cli, request(200), 1, 200],
  ["CLI, reuse + summary", cli, request(200, "summary"), 1, 200],
];

builds();
console.log("Door/Desk, 3 workers. The only cover costs 25 extra and moves one other task.");
console.log(
  "20 fresh processes per case. Builds excluded. First = first complete response line from spawn.",
);
console.log(
  "Total through exit includes input pipe, Node startup, solving and JSON output. Excludes caller validation.",
);
console.log(
  "Sequential rebuilds per line. Reuse sends one query batch. UTF-8 wire bytes include envelopes and LF.",
);
console.log("Inline SDK input is embedded in the eval source. Input bytes count stdin only.");
const samples = cases.map(() => []);
for (let i = 0; i < 20; i++) {
  for (const [j, [, args, line, lines, perLine]] of cases.entries()) {
    const { ms, first, output } = await run(args, line, lines);
    check(output, lines, perLine);
    samples[j].push({ ms, first, bytes: Buffer.byteLength(output) });
  }
}
console.table(
  cases.map(([scope, , line, lines, perLine], i) => {
    const runs = samples[i],
      times = runs.map((r) => r.ms),
      count = lines * perLine;
    return {
      scope,
      answers: count,
      "first p50 ms": median(runs.map((r) => r.first)).toFixed(2),
      "total p50 ms": median(times).toFixed(2),
      "total p95 ms": quantile(times, 0.95).toFixed(2),
      "p50 ms/answer": (median(times) / count).toFixed(4),
      "in B/answer": (Buffer.byteLength(line) / perLine).toFixed(1),
      "out B/answer": (runs[0].bytes / count).toFixed(1),
    };
  }),
);
