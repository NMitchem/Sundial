// Price every nurse on every Lisbon case, with a plan and a check behind each
// price. Run fetch.mjs first. See README.md for what is timed.
//   node run.mjs [--ward 32|19] [--json FILE]
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { checkPlan, checkProof } from "./check.mjs";
import { Desk } from "./desk.mjs";

const flag = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const ward = flag("--ward", "32"), file = new URL(`data/lisbon${ward}.json`, import.meta.url);
if (!existsSync(file)) throw new Error("Run node fetch.mjs first");
const cases = JSON.parse(readFileSync(file)), published = JSON.parse(readFileSync(new URL("published.json", import.meta.url))).cases[ward];
const RUNS = 5;
const rank = (xs, p) => [...xs].sort((a, b) => a - b)[Math.ceil(p * xs.length) - 1];
const clock = (fn) => { const t = performance.now(), value = fn(); return [performance.now() - t, value]; };

function judge(c, q, a) {
  if (a.status === "optimal") {
    assert.equal(checkPlan(c, a.roster, q), a.cost);
    const bound = checkProof(c, q, a.proof);
    assert(bound <= a.cost);
    return bound === a.cost ? "plan and proof" : "plan, optimum from search";
  }
  if (!a.proof) return a.how === "absent" ? "absent that day" : "impossible, from search";
  assert(checkProof(c, q, a.proof, true));
  return "impossible, proved";
}

const methods = {}, rows = [], outcomes = { involve: {}, take: {} }, mismatches = [], questionMs = [];
for (let run = 0; run <= RUNS; run++)
  for (const c of cases) {
    const start = Math.min(...c.absent.map(([, d]) => d)), away = new Set(c.absent.map(String));
    const nurses = c.nurses.map((_, n) => n).filter((n) => c.need.some((_, d) => d >= start && !away.has(`${n},${d}`)));
    const lost = c.absent.filter(([n, d]) => c.roster[n][d] !== null).map(([n, d]) => [d, c.roster[n][d]]);
    const involve = nurses.map((n) => ({ involve: n })), take = lost.flatMap(([d, s]) => nurses.map((n) => ({ take: [n, d, s] })));

    const [firstMs, [desk, best]] = clock(() => { const k = new Desk(c); return [k, k.repair()]; });
    const ask = (qs) => qs.map((q) => { const [ms, a] = clock(() => desk.answer(q)); if (run && q.involve !== undefined) questionMs.push(ms); return a; });
    const [menuMs, menu] = clock(() => ask(involve));
    // Lost shifts are asked once. Repeating all of them takes minutes.
    const [takeMs, taken] = run === 1 ? clock(() => ask(take)) : [null, []];
    const [checkMs, kinds] = clock(() => involve.map((q, i) => judge(c, q, menu[i])));
    const takenKinds = taken.map((a, i) => judge(c, take[i], a));
    assert.equal(judge(c, {}, best), "plan and proof");
    desk.dispose();
    // The same questions without reuse: a new model for each nurse.
    const [rebuildMs, again] = run === 1 ? clock(() => involve.map((q) => { const k = new Desk(c), a = k.answer(q); k.dispose(); return a; })) : [null, null];
    // The same model, but fractions go straight to the integer program.
    const [searchMs, searched] = run === 1 ? clock(() => { const k = new Desk(c, { pin: false }), a = (k.repair(), involve.map((q) => k.answer(q))); k.dispose(); return a; }) : [null, null];
    if (!run) continue; // warm-up
    if (run === 1) {
      kinds.forEach((k) => (outcomes.involve[k] = (outcomes.involve[k] ?? 0) + 1));
      takenKinds.forEach((k) => (outcomes.take[k] = (outcomes.take[k] ?? 0) + 1));
      for (const other of [again, searched]) other.forEach((a, i) => assert.deepEqual([a.status, a.cost], [menu[i].status, menu[i].cost]));
      for (const a of menu) methods[a.how] = (methods[a.how] ?? 0) + 1;
      const more = menu.filter((a) => a.status === "impossible" || a.cost > best.cost).length, [cost, count, dearer] = published[c.id];
      if (best.cost !== cost || nurses.length !== count || more !== dearer) mismatches.push({ id: c.id, ours: [best.cost, nurses.length, more], published: [cost, count, dearer] });
      const proofs = menu.filter((a) => a.proof).map((a) => a.proof.rules.length);
      rows.push({ id: c.id, ...desk.size, nurses: nurses.length, lost: lost.length, proofLines: rank(proofs, 0.5), rebuildMs, searchMs, runs: [] });
    }
    rows.find((r) => r.id === c.id).runs.push({ firstMs, menuMs, checkMs, totalMs: firstMs + menuMs + checkMs, takeMs: run === 1 && lost.length ? takeMs / lost.length : null });
  }

const column = (k) => rows.map((r) => rank(r.runs.map((x) => x[k]).filter((x) => x !== null), 0.5)).filter((x) => x !== undefined);
const line = (name, xs) => console.log(name.padEnd(46), ...[0.5, 0.95, 1].map((p) => rank(xs, p).toFixed(1).padStart(9)));
console.log(`Node ${process.version}, ${cpus()[0].model}, HiGHS Wasm. ${cases.length} cases, median of ${RUNS} runs each, milliseconds`);
console.log("".padEnd(46), "      p50       p95       max");
line("Build the model and find the cheapest repair", column("firstMs"));
line("Then price every nurse, with plans and proofs", column("menuMs"));
line("Check all of those plans and proofs", column("checkMs"));
line("Total", column("totalMs"));
line("One nurse, one question", questionMs);
line("Repair and price without pinning (one run)", rows.map((r) => r.searchMs));
line("Price every nurse from scratch (one run)", rows.map((r) => r.rebuildMs));
line("Price every nurse for one lost shift (one run)", column("takeMs"));
line("Published: bounds for every nurse, no plans", Object.values(published).map((p) => p[4]));
console.log("How each nurse was priced:", methods);
console.log("Who could change a day:", outcomes.involve);
console.log("Who could take a lost shift:", outcomes.take);
console.log("Differences from the published costs and counts:", mismatches.length ? mismatches : "none");
if (flag("--json")) writeFileSync(flag("--json"), JSON.stringify({ ward, methods, node: process.version, cpu: cpus()[0].model, outcomes, mismatches, rows }, null, 1) + "\n");
