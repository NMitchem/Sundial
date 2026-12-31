// M6 research oracle. Every published assignment is explicit. No SDK solver,
// optimal-anchor assumption or restriction to a single displacement chain.
import { pathToFileURL } from "node:url";

function requireInput(ok, message) {
  if (!ok) throw new RangeError(message);
}

function fields(value, names) {
  requireInput(value && typeof value === "object" && !Array.isArray(value), "Expected a record");
  for (const key of Object.keys(value)) requireInput(names.includes(key), "Unknown field " + key);
}

export function repair(input) {
  fields(input, ["tasks", "slots", "costs", "published", "locks", "target", "maxMoves", "edits"]);
  const { tasks, slots, costs, published, locks = [], target, maxMoves, edits = [] } = input;
  const ids = (xs) => Array.isArray(xs) && new Set(xs).size === xs.length &&
    Array.from(xs).every((id) => typeof id === "string" && id.length > 0);
  requireInput(ids(tasks) && ids(slots) && ids(published) && ids(locks), "Expected unique string IDs");
  const n = tasks.length, m = slots.length, q = tasks.indexOf(target);
  requireInput(q >= 0 && n <= m && m <= 12, "Expected a known target and at most 12 workers");
  requireInput(Number.isSafeInteger(maxMoves) && maxMoves >= 0, "Invalid move cap");
  requireInput(locks.every((task) => tasks.includes(task)), "Unknown lock");
  requireInput(published.length === n && Array.isArray(costs) && costs.length === n, "Missing post");
  const price = (x) => Number.isSafeInteger(x) && Math.abs(x) <= Math.floor(Number.MAX_SAFE_INTEGER / (2 * n));
  const home = published.map((worker) => slots.indexOf(worker));
  let anchor = 0;
  for (const [i, row] of costs.entries()) {
    requireInput(Array.isArray(row) && row.length === m, "Invalid cost row");
    for (const c of row) requireInput(c === null || price(c), "Unsafe assignment cost");
    requireInput(home[i] >= 0 && row[home[i]] !== null, "Published plan is infeasible");
    anchor += row[home[i]];
  }

  // The only possible edits are those explicitly priced by the caller.
  // Validate even expensive or redundant choices before reporting a winner.
  requireInput(Array.isArray(edits), "Expected a list of edits");
  for (const e of edits) {
    const common = ["kind", "task", "price"];
    fields(e, e?.kind === "qualify" ? [...common, "slot", "cost"] : common);
    requireInput(Number.isSafeInteger(e.price) && e.price >= 0, "Invalid edit price");
    if (e.kind === "release") {
      requireInput(locks.includes(e.task), "Only a locked post can be released");
    } else {
      requireInput(e.kind === "qualify" && price(e.cost), "Expected a release or priced qualification");
      requireInput(costs[tasks.indexOf(e.task)]?.[slots.indexOf(e.slot)] === null, "Expected a forbidden pair");
    }
  }

  const others = tasks.map((_, i) => i).filter((i) => i !== q);
  const rank = (a, b) => a.cost - b.cost || a.moves.length - b.moves.length;
  function trial(edit) {
    const fixed = new Set(locks);
    const matrix = costs.map((row) => row.slice());
    if (edit?.kind === "release") fixed.delete(edit.task);
    if (edit?.kind === "qualify") matrix[tasks.indexOf(edit.task)][slots.indexOf(edit.slot)] = edit.cost;
    const allowed = (i, j) => matrix[i][j] !== null && (!fixed.has(tasks[i]) || home[i] === j);

    // After fixing the first replacement, every depth consumes one worker.
    // The used mask determines the remaining suffix of posts. For each exact
    // move count, keep a cheapest witness and count *all* legal completions.
    // At most 11! completions survive one absence, exact in integer arithmetic.
    const memo = new Map();
    function suffix(depth, used) {
      if (memo.has(used)) return memo.get(used);
      if (depth === others.length) return [{ cost: 0, count: 1, workers: [] }];
      const i = others[depth], best = [];
      for (let j = 0; j < m; j++) {
        if ((used & (1 << j)) || !allowed(i, j)) continue;
        const tails = suffix(depth + 1, used | (1 << j));
        tails.forEach((tail, moves) => {
          const k = moves + Number(j !== home[i]);
          const cost = matrix[i][j] + tail.cost;
          const prev = best[k];
          if (!prev || cost < prev.cost) {
            best[k] = { cost, count: prev?.count ?? 0, workers: [j, ...tail.workers] };
          }
          best[k].count += tail.count;
        });
      }
      memo.set(used, best);
      return best;
    }

    const options = [], blocked = [];
    for (const [j, slot] of slots.entries()) {
      if (j === home[q]) blocked.push({ slot, reason: "absent" });
      else if (!allowed(q, j)) blocked.push({ slot, reason: "forbidden or locked" });
      else {
        const tails = suffix(0, (1 << j) | (1 << home[q]));
        const minimum = tails.findIndex(Boolean);
        if (minimum < 0) blocked.push({ slot, reason: "no completion" });
        else if (minimum > maxMoves) blocked.push({ slot, reason: "move cap", minimum });
        else {
          let count = 0, best;
          tails.forEach((tail, k) => {
            if (k > maxMoves) return;
            count += tail.count;
            if (!best || tail.cost < best.cost) best = tail;
          });
          const chosen = best.workers.slice();
          chosen.splice(q, 0, j);
          const moves = [];
          const pairs = chosen.map((s, i) => {
            if (i !== q && s !== home[i]) moves.push({ task: tasks[i], from: published[i], to: slots[s] });
            return { task: tasks[i], slot: slots[s], cost: matrix[i][s] };
          });
          const cost = matrix[q][j] + best.cost;
          options.push({ slot, cost, extraCost: cost - anchor, moves, pairs, count });
        }
      }
    }
    return { edit, price: edit?.price ?? 0, options: options.sort(rank), blocked };
  }

  const trials = [null, ...edits].map(trial);
  const feasible = trials.filter((t) => t.options.length);
  const best = feasible.sort((a, b) =>
    a.price - b.price || Number(!!a.edit) - Number(!!b.edit) || rank(a.options[0], b.options[0]),
  )[0] ?? null;
  return { anchor, absent: published[q], trials, best };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const roster = {
    tasks: ["Door", "Desk", "Archive"],
    slots: ["Jo", "Alex", "Bea", "Dev"],
    costs: [[100, 120, null, null], [null, 90, 95, null], [null, null, 78, 80]],
    published: ["Jo", "Alex", "Dev"],
    locks: ["Desk", "Archive"],
    target: "Door",
    edits: [
      { kind: "qualify", task: "Door", slot: "Dev", cost: 105, price: 1 },
      { kind: "release", task: "Desk", price: 4 },
      { kind: "qualify", task: "Door", slot: "Bea", cost: 105, price: 7 },
    ],
  };
  for (const maxMoves of [0, 1, 2]) {
    console.log(JSON.stringify({ maxMoves, ...repair({ ...roster, maxMoves }) }));
  }
}
