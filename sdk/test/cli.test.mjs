import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" }));
function pipe(lines, code = 0) {
  const command = spawnSync(process.execPath, [cli], {
    encoding: "utf8",
    input: lines.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n"),
  });
  assert.equal(command.status, code, command.stderr);
  assert.equal(command.stderr, "");
  const output = command.stdout
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.equal(output.length, lines.length);
  return output;
}
const example = run("--example");
test("CLI schema, cover witnesses, compact results and reproducibility", () => {
  assert.equal(run("--schema").oneOf.length, 3);
  const [a, b, c] = pipe([example, { ...example, detail: "summary" }, example]);
  assert.deepEqual(a, c);
  assert.deepEqual(a.results[1], []);
  const best = a.results[2][0];
  assert.equal(best.extraCost, 25);
  assert.equal(best.pairs[1].slot, "Bea");
  assert.deepEqual(b.results[2][0].moves, best.moves);
  assert(!("pairs" in b.results[2][0]));
});
test("invalid constraints fail the transaction, while later lines stay usable", () => {
  const bad = { ...example, queries: [{ op: "lock", task: "Door", slot: "Bea" }, { op: "solve" }] };
  const lines = pipe(
    [
      "{",
      bad,
      { ...example, allowUnstaffed: true },
      { ...example, queries: [{ op: "options", task: "Door", limit: 3 }] },
      { ...example, version: 2 },
      example,
    ],
    1,
  );
  assert.equal(lines[0].error.code, "INVALID_JSON");
  assert.equal(lines[1].error.code, "INFEASIBLE_LOCK");
  assert.equal(lines[1].error.queryIndex, 0);
  assert(!lines[1].results);
  for (const r of lines.slice(2, -1)) assert.equal(r.error.code, "INVALID_REQUEST");
  assert.equal(lines.at(-1).results[0].cost, 190);
});
test("allocation and scheduling accept data only and report failed queries", () => {
  const a = {
    version: 1,
    model: { kind: "allocation", items: [{ id: "X", gains: [10, 5] }] },
    queries: [{ op: "range" }, { op: "solve", budget: 1 }],
  };
  const s = {
    version: 1,
    model: { kind: "schedule", activities: [{ id: "A", start: 0, end: 1, value: 4 }] },
    queries: [{ op: "lock", id: "A" }, { op: "locks" }, { op: "options" }],
  };
  const [x, y, z] = pipe([a, s, { ...a, queries: [...a.queries, { op: "solve", budget: 3 }] }], 1);
  assert.equal(x.results[1].marginal, 5);
  assert.deepEqual(y.results[1], ["A"]);
  assert.deepEqual(y.results[2], []);
  assert.equal(z.error.queryIndex, 2);
});

test("edit branches are isolated and invalid revisions fail closed", () => {
  const fork = { op: "fork", name: "absence" };
  const ban = { op: "setCost", task: "Door", slot: "Jo", cost: null };
  const unlock = { op: "setCost", task: "Door", slot: "Bea", cost: 101 };
  const prices = { op: "prices", task: "Door" };
  const main = { op: "use", name: "main" };
  const stories = [
    [fork, ban, prices, unlock, prices, main, prices, { op: "use", name: "absence" }, { op: "solve" }],
    [fork, ban, { ...ban, slot: "Alex" }, prices],
    [fork, fork],
    [{ op: "use", name: "absence" }],
    [{ ...ban, cost: 0.5 }],
    [{ op: "fork", name: "" }],
    [{ op: "use", name: "" }],
  ];
  const [good, blocked, ...bad] = pipe(stories.map((queries) => ({ ...example, queries })), 1);
  assert.deepEqual(good.results[0], { branch: "absence" });
  assert.deepEqual(good.results[2], [{ slot: "Alex", cost: 215, extraCost: 0 }]);
  assert.equal(good.results[4][1].extraCost, 0);
  assert.equal(good.results[6][0].slot, "Jo");
  assert.equal(good.results[6][0].cost, 190);
  assert.equal(good.results[8].cost, 191);
  assert.equal(blocked.error.code, "INFEASIBLE_EDIT");
  assert.equal(blocked.error.queryIndex, 2);
  assert.equal(blocked.results, undefined);
  assert(bad.every((r) => !r.ok && r.error.code === "INVALID_REQUEST"));
  assert(bad.slice(-2).every((r) => r.error.phase === "validate"));
});

test("compact budget queries preserve impossible targets and integer zero", () => {
  const [reply] = pipe([{
    version: 1,
    model: { kind: "allocation", items: [{ id: "x", gains: [3, 2, -1] }] },
    queries: [
      { op: "minBudget", target: 0 }, { op: "fork", name: "trial" },
      { op: "valueAt", budget: 3 }, { op: "minBudget", target: 5 },
      { op: "use", name: "main" }, { op: "minBudget", target: 6 },
    ],
  }]);
  assert.deepEqual(reply.results, [0, { branch: "trial" }, 4, 2, { branch: "main" }, null]);
});

test("CLI exports checkable prices only with a complete witness", async () => {
  const { verifyAssignment } = await import("sundial-live");
  const queries = [{ op: "certificate" }];
  const [a, b] = pipe([{ ...example, queries }, { ...example, queries, detail: "summary" }], 1);
  assert(verifyAssignment(example.model, [], a.results[0]));
  assert.equal(b.error.code, "INVALID_REQUEST");
});
