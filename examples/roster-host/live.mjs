// The whole path on a made-up month: two sick calls, a plan that's out of date,
// one that's been tampered with, a refusal, an accepted repair, a lost reply
// and a killed server. The solver runs here and the server only checks.
//
//   cargo build && node live.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Desk } from "../../sdk/bench/roster/desk.mjs";
import { numbered, wards } from "../../sdk/bench/ward-use/cases.mjs";

const BASE = "http://127.0.0.1:8087", home = mkdtempSync(join(tmpdir(), "roster-host-"));
const binary = new URL("target/debug/roster-host", import.meta.url).pathname;

// Stands in for the service that messages staff. Applies each key once.
const messages = new Map();
const notifier = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    messages.set(req.headers["idempotency-key"], Object.fromEntries(new URLSearchParams(body)));
    res.end();
  });
});
notifier.listen(0, "127.0.0.1");
await once(notifier, "listening");

let keys = 0, server;
async function call(method, path, body, key = `live-${++keys}`) {
  const r = await fetch(BASE + path, { method, headers: method === "POST" ? { "idempotency-key": key, "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json(), replayed: r.headers.get("idempotent-replayed") === "true" };
}
async function start() {
  server = spawn(binary, ["--outbound-base", `notify.example=http://127.0.0.1:${notifier.address().port}`], { cwd: home, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("the server didn't start. Is port 8087 in use?");
    try { await fetch(`${BASE}/wards/1`); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error("the server didn't answer");
}
async function until(test) {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 25));
  assert(test(), "timed out");
}
const say = (what, r) => console.log(`${what.padEnd(58)} ${r.status} ${JSON.stringify(r.body.conflict ?? r.body).slice(0, 110)}`);

// What any author does: read the ward, solve, and send the plan with its revision.
async function plan(keep = []) {
  const { body } = await call("GET", "/wards/1"), desk = new Desk({ ...body.case, price: body.case.price ?? undefined });
  const a = keep.length ? desk.refuse(keep) : desk.repair();
  desk.dispose();
  assert.equal(a.status, "optimal");
  return { proposal: { revision: body.revision, cost: a.cost, roster: a.roster }, now: body.case };
}
const moved = (c, roster) => roster.flatMap((row, n) => row.flatMap((s, d) => (s !== c.roster[n][d] && !c.absent.some(([m, e]) => m === n && e === d) ? [[n, d]] : [])));

try {
  await start();
  const { id, absent, price, ...month } = { id: 0, ...numbered(wards()[1].ward) };
  const from = Math.min(...absent.map(([, d]) => d));
  // A second person, working three days later, calls in while the first plan is being made.
  const second = [month.roster.findIndex((row, n) => !absent.some(([m]) => m === n) && row[from + 3] !== null), from + 3];

  let r = await call("POST", "/wards/1", { ...month, absent: [], from, price });
  say(`${month.nurses.length} people, ${month.days} days: published`, r);
  assert.equal(r.status, 201);
  for (const [nurse, day] of absent) r = await call("POST", "/wards/1/absences", { nurse, day });
  say(`sick calls for ${absent.length} days`, r);
  const early = await plan();
  r = await call("POST", "/wards/1/absences", { nurse: second[0], day: second[1] });
  say("someone else calls in while that's being solved", r);

  r = await call("POST", "/wards/1/repairs", early.proposal);
  say("the first plan arrives late", r);
  assert.deepEqual([r.status, r.body.conflict.reason, r.body.conflict.revision], [409, "outdated", early.proposal.revision + 1]);

  const offer = await plan(), asked = moved(offer.now, offer.proposal.roster);
  const forged = structuredClone(offer.proposal);
  forged.roster[second[0]][second[1]] = month.roster[second[0]][second[1]];
  r = await call("POST", "/wards/1/repairs", forged);
  say("a plan that puts the sick person back on", r);
  assert.deepEqual([r.status, r.body.conflict.reason], [409, "illegal"]);
  r = await call("POST", "/wards/1/repairs", { ...offer.proposal, cost: offer.proposal.cost - 1 });
  say("a plan that understates its cost", r);
  assert.deepEqual([r.status, r.body.conflict.reason], [409, "price"]);
  assert.equal(messages.size, 0);

  const agreed = await plan([asked[0]]), key = "the-accepted-one";
  assert(!moved(agreed.now, agreed.proposal.roster).some((m) => String(m) === String(asked[0])));
  console.log(`nurse ${asked[0][0]} says no to day ${asked[0][1]}: the repair goes from ${offer.proposal.cost} to ${agreed.proposal.cost}`);
  r = await call("POST", "/wards/1/repairs", agreed.proposal, key);
  say("the next best repair", r);
  assert.equal(r.status, 200);
  const people = [...new Set(moved(agreed.now, agreed.proposal.roster).map(([n]) => n))].sort((a, b) => a - b);
  assert.deepEqual(r.body.changed, people);

  // The caller never saw that reply, and the server dies at once.
  server.kill("SIGKILL");
  await once(server, "exit");
  await start();
  const again = await call("POST", "/wards/1/repairs", agreed.proposal, key);
  say("server killed and restarted, same request sent again", again);
  assert.deepEqual([again.status, again.replayed, again.body], [200, true, r.body]);
  const after = await call("GET", "/wards/1");
  assert.deepEqual([after.body.revision, after.body.case.roster], [agreed.proposal.revision + 1, agreed.proposal.roster]);

  await until(() => messages.size >= people.length);
  await new Promise((r) => setTimeout(r, 1000));
  assert.deepEqual([...messages.values()].map((m) => Number(m.nurse)).sort((a, b) => a - b), people);
  console.log(`messages sent: ${messages.size}, one each to nurses ${people.join(", ")}`);
} finally {
  server?.kill("SIGKILL");
  notifier.close();
  rmSync(home, { recursive: true, force: true });
}
