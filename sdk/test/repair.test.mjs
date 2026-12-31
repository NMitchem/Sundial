import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { repair } from "../bench/repair.mjs";

const roster = {
  tasks: ["Door", "A", "B"],
  slots: ["Jo", "Alex", "Bea", "Cy"],
  costs: [[10, null, null, 15], [null, 10, 6, null], [null, 6, 10, null]],
  published: ["Jo", "Alex", "Bea"],
  target: "Door",
  maxMoves: 2,
};

test("a disjoint improving swap changes the true published-plan premium from +5 to -3", () => {
  const snapshot = structuredClone(roster);
  for (const maxMoves of [0, 1]) {
    const answer = repair({ ...roster, maxMoves }).best.options[0];
    assert.equal(answer.extraCost, 5);
    assert.equal(answer.count, 1);
  }
  const answer = repair(roster).best.options[0];
  assert.equal(answer.extraCost, -3);
  assert.equal(answer.count, 2);
  assert.deepEqual(answer.moves, [
    { task: "A", from: "Alex", to: "Bea" },
    { task: "B", from: "Bea", to: "Alex" },
  ]);
  assert.equal(repair({ ...roster, locks: ["B"] }).best.options[0].extraCost, 5);
  assert.deepEqual(roster, snapshot);
});

test("the documented experiment distinguishes permission price, wages and the move cap", () => {
  const script = fileURLToPath(new URL("../bench/repair.mjs", import.meta.url));
  const runs = execFileSync(process.execPath, [script], { encoding: "utf8" }).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(runs.length, 3);
  for (const { maxMoves, anchor, absent, best, trials } of runs) {
    assert.equal(anchor, 270);
    assert.equal(absent, "Jo");
    assert.deepEqual(trials[0].options, []);
    assert.deepEqual(trials[1].options, []); // Dev still pinned to Archive.
    assert.equal(best.price, maxMoves ? 4 : 7);
    const plan = best.options[0];
    assert.equal(plan.cost, maxMoves ? 295 : 275);
    assert.deepEqual(plan.pairs.map((p) => p.slot), maxMoves ? ["Alex", "Bea", "Dev"] : ["Bea", "Alex", "Dev"]);
  }
  assert.deepEqual(runs[0].trials[2].blocked.find((b) => b.slot === "Alex"),
    { slot: "Alex", reason: "move cap", minimum: 1 });
});

test("immutability, optional releases, existing solutions and tied wages", () => {
  const fixed = { ...roster, locks: ["Door"] };
  assert.equal(repair(fixed).best, null);
  const edits = [{ kind: "release", task: "Door", price: 3 }];
  assert.equal(repair({ ...fixed, edits }).best.price, 3);
  const zero = { ...roster, locks: ["B"], edits: [{ kind: "release", task: "B", price: 0 }] };
  assert.equal(repair(zero).best.edit, null);
  const tied = repair({ ...roster, costs: roster.costs.map((row) => row.map(() => 0)) });
  assert.deepEqual(tied.best.options.map((o) => [o.slot, o.moves.length]), [["Cy", 0], ["Alex", 1], ["Bea", 1]]);
  const impossible = { ...roster, slots: roster.slots.slice(0, 3), costs: roster.costs.map((r) => r.slice(0, 3)) };
  assert.equal(repair(impossible).best, null);
});

test("two edits that only work together cannot silently become one", () => {
  const model = {
    tasks: ["Door", "Desk"], slots: ["Jo", "Alex", "Bea"],
    published: ["Jo", "Alex"], target: "Door", locks: ["Desk"],
    costs: [[10, null, null], [null, 12, 11]], maxMoves: 1,
    edits: [
      { kind: "release", task: "Desk", price: 1 },
      { kind: "qualify", task: "Door", slot: "Alex", cost: 12, price: 2 },
    ],
  };
  assert.equal(repair(model).best, null);
  assert.equal(repair({ ...model, locks: [], edits: model.edits.slice(1) }).best.price, 2);
});

test("the largest all-eligible experiment counts each of 11! completions once", () => {
  const slots = Array.from({ length: 12 }, (_, i) => String(i));
  const tasks = slots.slice(0, 11);
  const costs = tasks.map(() => slots.map(() => 1));
  const { options } = repair({ tasks, slots, costs, published: tasks, target: "5", maxMoves: 10 }).best;
  assert.equal(options.length, 11);
  assert.equal(options.reduce((total, o) => total + o.count, 0), 39_916_800);
});

test("all three-post eligibility graphs with the published plan agree with direct permutations", () => {
  // Nine optional edges, three required edges. Vary signed costs, the absent
  // worker, the locked post and the allowed move count.
  for (let mask = 0; mask < 512; mask++) {
    let bit = 0;
    const costs = roster.tasks.map((_, i) => roster.slots.map((_, j) =>
      i === j || (mask & (1 << bit++)) ? ((mask * (i + 3) + j * 7 + i * j) % 11) - 5 : null,
    ));
    for (let q = 0; q < 3; q++) {
      const lock = mask % 4;
      const locks = lock < 3 ? [roster.tasks[lock]] : [];
      const all = [];
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) {
        if (new Set([q, a, b, c]).size < 4) continue;
        const plan = [a, b, c];
        if (lock < 3 && plan[lock] !== lock) continue;
        if (plan.some((j, i) => costs[i][j] === null)) continue;
        const cost = costs[0][a] + costs[1][b] + costs[2][c];
        const changes = plan.filter((j, i) => j !== i && i !== q).length;
        all.push({ plan, cost, changes });
      }
      all.sort((a, b) => a.cost - b.cost || a.changes - b.changes);
      for (let maxMoves = 0; maxMoves <= 2; maxMoves++) {
        const { options, blocked } = repair({ ...roster, costs, target: roster.tasks[q], locks, maxMoves }).trials[0];
        assert.equal(new Set([...options, ...blocked].map((r) => r.slot)).size, 4);
        for (const [s, slot] of roster.slots.entries()) {
          const valid = all.filter((x) => x.plan[q] === s && x.changes <= maxMoves);
          const option = options.find((r) => r.slot === slot);
          if (!valid.length) assert.equal(option, undefined);
          else {
            assert.equal(option.count, valid.length);
            assert.equal(option.cost, valid[0].cost);
            assert.equal(option.moves.length, valid[0].changes);
            assert.deepEqual(option.pairs.map((p) => p.slot), valid[0].plan.map((j) => roster.slots[j]));
          }
        }
      }
    }
  }
});

test("malformed inputs, unsupported sizes and invalid edits fail before selecting a repair", () => {
  for (const overrides of [
    { published: ["Jo", "Jo", "Bea"] }, { published: ["Alex", "Jo", "Bea"] },
    { slots: Array.from({ length: 13 }, (_, i) => String(i)) }, { locks: ["unknown"] },
    { target: "missing" }, { maxMoves: -1 }, { maxMoves: 1.5 }, { restHours: 8 },
    { costs: [[Number.MAX_SAFE_INTEGER, 0, 1, 2], ...roster.costs.slice(1)] },
    { edits: [{ kind: "release", task: "Door", price: 1 }] },
    { edits: [{ kind: "qualify", task: "A", slot: "Alex", cost: 1, price: 2 }] },
    { edits: [{ kind: "qualify", task: "B", slot: "Cy", cost: 1, price: -1 }] },
    { edits: [{ kind: "freeze", task: "Door", price: 1 }] },
  ]) assert.throws(() => repair({ ...roster, ...overrides }), RangeError);
});
