import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

test("the agent guide runs as written, including the price edit and rejected lock", () => {
  const guide = readFileSync(new URL("../../docs/GUIDE.md", import.meta.url), "utf8");
  const requests = Array.from(guide.matchAll(/```json\r?\n([^\r\n]+)\r?\n```/g), (m) => m[1]);
  assert.equal(requests.length, 5);
  const example = JSON.parse(execFileSync(process.execPath, [cli, "--example"], { encoding: "utf8" }));
  assert.deepEqual(JSON.parse(requests[0]), example);
  example.model.costs[1][2] = 105;
  const proc = spawnSync(process.execPath, [cli], {
    encoding: "utf8",
    input: [...requests, JSON.stringify(example)].join("\n") + "\n",
  });
  assert.equal(proc.status, 1, proc.stderr);
  assert.equal(proc.stderr, "");
  const replies = proc.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(replies.map((r) => r.ok), [true, true, true, true, false, true]);
  const [cover, crew, farm, films, failure, edit] = replies;

  const [base, direct, choices] = cover.results;
  assert.equal(base.cost, 190);
  assert.deepEqual(direct, []);
  assert.equal(choices.length, 1);
  assert.equal(choices[0].cost, 215);
  assert.equal(choices[0].extraCost, 25);
  assert.deepEqual(choices[0].moves, [{ task: "Desk", from: "Alex", to: "Bea" }]);
  assert.deepEqual(choices[0].pairs.map((p) => p.slot), ["Alex", "Bea"]);
  assert.equal(edit.results[2][0].extraCost, 35);

  const [options, blocked] = crew.results;
  assert.deepEqual(options.map((o) => o.slot), ["Cy"]);
  assert.equal(options[0].pairs.length, 3);
  assert.equal(blocked.status, "infeasible");
  assert.equal(blocked.conflict.tasks.length, 3);
  assert.equal(blocked.conflict.slots.length, 2);

  const [range, allocation, impact] = farm.results;
  assert.deepEqual(range, { min: 0, max: 6 });
  assert.deepEqual(allocation.amounts, [2, 1]);
  assert.equal(allocation.value, 35);
  assert.deepEqual(impact, { deltaValue: 6, deltaAmounts: [0, 1] });

  const [locked, repair, locks] = films.results;
  assert.equal(locked.value, 15);
  assert.equal(repair.result.value, 10);
  assert.deepEqual(repair.release, ["Moon"]);
  assert.deepEqual(locks, ["Moon"]);
  assert.equal(failure.error.code, "INFEASIBLE_LOCK");
  assert.equal(failure.error.queryIndex, 0);
  assert.equal("results" in failure, false);
});
