// Run after npm run build in sdk/ and cargo build --release -p sundial-live.
// Both commands receive identical v1 lines. Include full plans and all checks.
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { once } from "node:events";
import { statSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { verifyAssignment } from "sundial-live/verify";
import { roster, scenarios } from "./roster.mjs";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const native = process.argv.slice(2).find((arg) => arg !== "--parity-only") ?? fileURLToPath(new URL("../../target/release/sundial-live", import.meta.url));
const engines = { node: [process.execPath, cli], rust: [native] };
const door = JSON.parse(execFileSync(process.execPath, [cli, "--example"]));
assert.deepEqual(JSON.parse(execFileSync(native, ["--example"])), door);

function call([program, ...args], input) {
  const start = performance.now();
  const raw = spawnSync(program, args, { input, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const ms = performance.now() - start;
  assert.equal(raw.error, undefined);
  assert.equal(raw.stderr, "");
  assert([0, 1].includes(raw.status));
  const replies = raw.stdout.trimEnd().split("\n").map((x) => JSON.parse(x));
  assert.equal(raw.status, replies.some((r) => !r.ok) ? 1 : 0);
  return { ms, replies };
}

function parity() {
  let seed = 9328;
  const draw = (n) => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 8) % n;
  const lines = [];
  for (let i = 0; i < 512; i++) {
    const n = 1 + draw(7), m = n + draw(4);
    const tasks = Array.from({ length: n }, (_, j) => "t" + j);
    const slots = Array.from({ length: m }, (_, j) => "s" + j);
    const costs = tasks.map((_, r) => slots.map((_, s) => r !== s && draw(3) === 0 ? null : draw(5) - 2));
    const queries = [{ op: "solve" }];
    for (let k = 0; k < 4; k++) {
      const r = draw(n), task = tasks[r];
      queries.push(
        { op: "preview", task, slot: slots[draw(m)] },
        { op: "lock", task, slot: slots[r] },
        { op: "cover", task: tasks[draw(n)], maxMoves: draw(8) },
        { op: "locks" },
        { op: "unlock", task: tasks[draw(n)] },
      );
    }
    queries.push({ op: "clear" }, { op: "lock", task: tasks[0], slot: slots[draw(m)] },
      { op: "cover", task: tasks[0], maxMoves: n });
    lines.push({ version: 1, model: { kind: "assignment", tasks, slots, costs }, queries,
      detail: i % 2 ? "full" : "summary" });
  }
  const input = lines.map((x) => JSON.stringify(x)).join("\n") + "\n";
  const expected = call(engines.node, input).replies;
  const actual = call(engines.rust, input).replies;
  assert.equal(actual.length, lines.length);
  let passed = 0;
  for (const [i, reply] of actual.entries()) {
    assert.deepEqual(reply, expected[i], "Mismatch at fixture " + i);
    if (reply.ok) passed++;
    else assert.equal(reply.error.code, "INFEASIBLE_LOCK");
  }
  // Reuse the first forced home edge on each trace. This is supplied
  // separately to the verifier so the native solver cannot weaken the lock.
  const proofLines = lines.map(({ model, queries }) => ({
    version: 1, model, queries: [queries[2], { op: "certificate" }],
  }));
  const certs = call(engines.rust, proofLines.map((x) => JSON.stringify(x)).join("\n") + "\n").replies;
  assert.equal(certs.length, proofLines.length);
  for (const [i, { model, queries }] of proofLines.entries()) {
    const { task, slot } = queries[0];
    assert(verifyAssignment(model, [[task, slot]], certs[i].results[1]), "Invalid native proof at " + i);
  }
  const wire = (cost, query) =>
    `{"version":1,"model":{"kind":"assignment","tasks":["A"],"slots":["C","D"],"costs":[[${cost},2]]},"queries":[${query}]}`;
  const forms = [
    wire("-0", '{"op":"solve"}'), wire("1", '{"op":"cover","task":"A","maxMoves":-0}'),
    wire("1", '["solve"]'), wire("1", '["lock","A","C"]'), wire("1", '"solve"'), wire("1", "null"),
  ].join("\n") + "\n";
  const [js, rs] = [engines.node, engines.rust].map((engine) => call(engine, forms).replies);
  for (const [i, reply] of rs.entries()) {
    if (js[i].ok) assert.deepEqual(reply, js[i], "Wire form " + i);
    else assert.equal(reply.error?.code, js[i].error.code, "Wire form " + i);
  }
  console.log(certs.length, "native proofs accepted by standalone verifier");
  console.log(lines.length, "matched request lines:", passed, "successful,", lines.length - passed, "rejected locks");
}

async function resident([program, ...args], input, expected) {
  const child = spawn(program, args, { stdio: ["pipe", "pipe", "inherit"] });
  const exited = once(child, "close");
  const output = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
  const times = [];
  try {
    for (let i = -10; i < 100; i++) {
      const start = performance.now();
      child.stdin.write(input);
      const line = await output.next();
      const ms = performance.now() - start;
      assert(!line.done);
      assert.deepEqual(JSON.parse(line.value), expected);
      if (i >= 0) times.push(ms);
    }
  } finally {
    child.stdin.end();
  }
  assert.equal((await exited)[0], 0);
  return times;
}

function stats(times) {
  times.sort((a, b) => a - b);
  return [0.5, 0.95].map((p) => times[Math.ceil(p * times.length) - 1].toFixed(3)).join(" / ");
}

async function measure(name, request) {
  const input = JSON.stringify(request) + "\n";
  const expected = call(engines.node, input).replies[0];
  assert(expected.ok);
  const cold = { node: [], rust: [] };
  for (let i = 0; i < 21; i++) {
    for (const key of i % 2 ? ["rust", "node"] : ["node", "rust"]) {
      const { ms, replies } = call(engines[key], input);
      assert.deepEqual(replies, [expected]);
      cold[key].push(ms);
    }
  }
  const report = [];
  for (const [key, command] of Object.entries(engines)) {
    report.push({ name, engine: key, cold: stats(cold[key]), resident: stats(await resident(command, input, expected)) });
  }
  console.table(report);
}

console.log(process.version, cpus()[0]?.model, "native bytes", statSync(native).size);
parity();
if (process.argv.includes("--parity-only")) process.exit(0);
console.log("ms p50 / p95, 21 fresh processes or 100 lines after 10 warm-ups. Includes I/O, excludes driver checks.");
await measure("Door & Desk", door);
const { tasks, slots, costs, closed } = roster(scenarios[1]);
await measure("Balanced", {
  version: 1,
  model: { kind: "assignment", tasks, slots, costs },
  queries: [
    ...closed.map((i) => ({ op: "lock", task: String(i), slot: String(i) })),
    { op: "solve" },
    { op: "cover", task: "1", maxMoves: 2 },
  ],
});
