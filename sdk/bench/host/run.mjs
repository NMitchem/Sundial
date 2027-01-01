// Does the Rust command's faster start matter inside an agent's own tool call?
// Costs real tokens. See README.md.
//   node run.mjs --check                                   the stopwatch, on made-up sessions
//   node run.mjs NEW_OUT_DIR_OUTSIDE_REPO --dry            the commands, without an agent
//   node run.mjs NEW_OUT_DIR_OUTSIDE_REPO [--sessions 3] [--rounds 6] [--model sonnet] [--seed N]
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus, loadavg } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { roster, scenarios } from "../roster.mjs";
import { session } from "../session.mjs";

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, "../../.."), argv = process.argv.slice(2);
const flag = (name, other) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : other);
const at = (a, p) => [...a].sort((x, y) => x - y)[Math.max(0, Math.ceil(p * a.length) - 1)], mid = (a) => at(a, 0.5);
const random = (seed) => () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 8) / 2 ** 24;
const PAUSE = 300;

const rust = join(repo, "target/release/sundial-live"), cli = join(repo, "sdk/dist/cli.js");
const arms = {
  nothing: (out) => `cat ask.json > ${out}`,
  rust: (out) => `${rust} < ask.json > ${out}`,
  node: (out) => `node ${cli} < ask.json > ${out}`,
  resident: (out) => `nc -U desk.sock < ask.json > ${out}`,
  late: (out) => `sleep ${PAUSE / 1000}; node ${cli} < ask.json > ${out}`,
};

/** Time each planned call from what the host reports. A call counts only if it's the planned one and was made alone. */
export function time(events, plan) {
  const calls = [], alone = new Map();
  for (const { ms, event } of events) for (const c of Array.isArray(event.message?.content) ? event.message.content : []) {
    if (c.type === "tool_use") (calls.push({ id: c.id, message: event.message.id, command: c.input?.command, asked: ms }), alone.set(event.message.id, (alone.get(event.message.id) ?? 0) + 1));
    if (c.type === "tool_result") Object.assign(calls.find((x) => x.id === c.tool_use_id) ?? {}, { answered: ms, failed: Boolean(c.is_error) });
  }
  return plan.map(({ arm, command }, i) => {
    const c = calls[i], next = calls[i + 1];
    const counts = c?.command === command && c.answered !== undefined && !c.failed && alone.get(c.message) === 1;
    // A step is the call and the agent's reply to it, up to the next call.
    return { arm, counts, call: counts ? c.answered - c.asked : null, step: counts && next ? next.asked - c.asked : null };
  });
}

/** The frozen rule. A session's first call is slow whatever it runs, so it's a warm-up and isn't judged. */
export function judge(all) {
  const rows = all.filter((r) => r.arm !== "warm");
  const good = rows.filter((r) => r.counts), of = (arm) => good.filter((r) => r.arm === arm).map((r) => r.call);
  const step = mid(good.filter((r) => r.step !== null && r.arm !== "late").map((r) => r.step));
  const gap = (a, b, pick = (x) => x) => mid(pick(of(a))) - mid(pick(of(b)));
  const next = random(20270101), again = (a) => a.map(() => a[Math.floor(next() * a.length)]);
  const draws = Array.from({ length: 4000 }, () => gap("node", "rust", again));
  const saved = gap("node", "rust"), pause = gap("late", "node");
  return {
    counted: good.length, planned: rows.length, step,
    calls: Object.fromEntries(Object.keys(arms).map((arm) => [arm, { n: of(arm).length, p50: mid(of(arm)), p95: at(of(arm), 0.95) }])),
    saved, savedRange: [at(draws, 0.025), at(draws, 0.975)], share: saved / step, pause,
    valid: good.length >= 0.9 * rows.length && Math.abs(pause - PAUSE) <= 100,
    rustEarnsMore: saved / step >= 0.1,
  };
}

function check() {
  // Sessions we wrote, where we know what each call took.
  const made = (cost, { together = false, swap = false, reply = 2000 } = {}) => {
    const plan = [{ arm: "warm", command: "do warm" }, ...Array.from({ length: 60 }, (_, i) => ({ arm: Object.keys(arms)[i % 5], command: `do ${i}` }))], events = [];
    let now = 0;
    plan.forEach(({ arm, command }, i) => {
      const id = `m${together ? i >> 1 : i}`;
      events.push({ ms: (now += reply), event: { type: "assistant", message: { id, content: [{ type: "tool_use", id: `t${i}`, input: { command: swap && i % 5 === 2 ? "other" : command } }] } } });
      events.push({ ms: (now += (cost[arm] ?? 1700) + (i % 7)), event: { type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${i}` }] } } });
    });
    return judge(time(events, plan));
  };
  const usual = { nothing: 100, rust: 103, node: 130, resident: 104, late: 430 };
  const small = made(usual), large = made({ ...usual, node: 530, late: 830 }), fast = made(usual, { reply: 50 });
  assert(Math.abs(small.saved - 27) <= 6 && small.valid && !small.rustEarnsMore);
  assert(Math.abs(large.saved - 427) <= 6 && large.valid && large.rustEarnsMore);
  assert(fast.rustEarnsMore, "the same saving counts when steps are short");
  assert(!made({ ...usual, late: 130 }).valid, "a stopwatch that misses the pause");
  assert(!made(usual, { together: true }).valid, "calls made together");
  assert(!made(usual, { swap: true }).valid, "calls we didn't plan");
  console.log("The stopwatch reads six made-up sessions correctly");
}

/** One Node command kept open behind a socket, one line per connection. */
async function resident(path) {
  const child = spawn(process.execPath, [cli], { stdio: ["pipe", "pipe", "inherit"] }), waiting = [];
  createInterface({ input: child.stdout }).on("line", (l) => waiting.shift().end(l + "\n"));
  const server = createServer({ allowHalfOpen: true }, (socket) => createInterface({ input: socket }).on("line", (l) => (waiting.push(socket), child.stdin.write(l + "\n"))));
  await new Promise((done) => server.listen(path, done));
  return () => (server.close(), child.stdin.end());
}

async function main() {
  const out = argv[0] && resolve(argv[0]), sessions = Number(flag("--sessions", 3)), rounds = Number(flag("--rounds", 6)), model = flag("--model", "sonnet"), seed = Number(flag("--seed", 20270101));
  if (!out || argv[0].startsWith("--") || existsSync(out) || !relative(repo, out).startsWith("..")) throw new Error("Usage: node run.mjs --check | NEW_OUT_DIR_OUTSIDE_REPO [--dry] [--sessions n] [--rounds n] [--model name]");
  const { tasks, slots, costs, closed } = roster(scenarios[1]);
  const ask = JSON.stringify({ version: 1, model: { kind: "assignment", tasks, slots, costs }, queries: [
    ...closed.map((i) => ({ op: "lock", task: String(i), slot: String(i) })), { op: "solve" }, { op: "cover", task: "1", maxMoves: 2 }] }) + "\n";
  const run = (program, args) => spawnSync(program, args, { input: ask, encoding: "utf8", maxBuffer: 2 ** 25 });
  const right = JSON.parse(run(process.execPath, [cli]).stdout);
  assert(right.ok);
  // The same two commands with no agent and no shell, at the same load.
  const bare = { rust: [], node: [] };
  for (let i = 0; i < 42; i++) {
    const [arm, program, args] = i % 2 ? ["rust", rust, []] : ["node", process.execPath, [cli]], start = performance.now();
    run(program, args);
    bare[arm].push(performance.now() - start);
  }
  const next = random(seed), done = [];
  for (let s = 1; s <= sessions; s++) {
    const cwd = join(out, `s${s}`), plan = [{ arm: "warm", file: "out/00.json" }];
    mkdirSync(join(cwd, "out"), { recursive: true });
    writeFileSync(join(cwd, "ask.json"), ask);
    for (let r = 0; r < rounds; r++) for (const arm of Object.keys(arms).map((a) => [next(), a]).sort((x, y) => x[0] - y[0]).map((x) => x[1]))
      plan.push({ arm, file: `out/${String(plan.length).padStart(2, "0")}.json` });
    for (const p of plan) p.command = (arms[p.arm] ?? arms.nothing)(p.file);
    const stop = await resident(join(cwd, "desk.sock")), load = loadavg()[0];
    let rows, costUsd = 0, ms = null;
    try {
      if (argv.includes("--dry")) {
        rows = [];
        for (const { arm, command } of plan) {
          const start = performance.now();
          // The server lives in this process, so don't block it.
          const code = await new Promise((ok) => spawn("sh", ["-c", command], { cwd, stdio: "inherit" }).on("close", ok));
          rows.push({ arm, counts: code === 0, call: performance.now() - start, step: null });
        }
      } else {
        const transcript = join(out, `s${s}.transcript.jsonl`);
        ({ costUsd, ms } = await session({ cwd, model, budget: 2, limit: 9e5, stop: 9e5, transcript, only: plan.map((p) => p.command), prompt: `We're timing some shell commands. Run each line below with the Bash tool, exactly as written and in this order. Make one call per message and wait for its result before the next. Don't add anything to a command, check the files or comment in between. After the last one, reply "done".\n\n${plan.map((p) => p.command).join("\n")}` }));
        rows = time(readFileSync(transcript, "utf8").trim().split("\n").map((l) => JSON.parse(l)), plan);
      }
    } finally { stop(); rmSync(join(cwd, "desk.sock"), { force: true }); }
    // A call that left the wrong answer behind doesn't count.
    rows.forEach((r, i) => {
      const file = join(cwd, plan[i].file), text = existsSync(file) ? readFileSync(file, "utf8") : "";
      try { assert.deepEqual(JSON.parse(text), ["warm", "nothing"].includes(r.arm) ? JSON.parse(ask) : right); } catch { Object.assign(r, { counts: false, wrong: true }); }
      r.session = s;
    });
    console.log(JSON.stringify({ session: s, counted: rows.filter((r) => r.counts).length, of: rows.length, ms, costUsd, load: +load.toFixed(1) }));
    done.push({ rows, costUsd, ms, load });
  }
  const rows = done.flatMap((d) => d.rows), host = execFileSync("claude", ["--version"], { encoding: "utf8" }).trim();
  const revision = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const result = { revision, host, model, seed, machine: cpus()[0].model, node: process.version, bytes: Buffer.byteLength(ask), costUsd: done.reduce((t, d) => t + (d.costUsd ?? 0), 0),
    load: done.map((d) => d.load), bare: Object.fromEntries(Object.entries(bare).map(([k, v]) => [k, { p50: mid(v), p95: at(v, 0.95) }])), ...(argv.includes("--dry") ? {} : judge(rows)), rows };
  writeFileSync(join(out, "results.json"), JSON.stringify(result, null, 1) + "\n");
  console.log(JSON.stringify({ ...result, rows: undefined }, null, 2));
}
await (argv.includes("--check") ? check() : main());
