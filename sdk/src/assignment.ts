/** A slot can be used once. Return null for an impossible pairing. */
export interface AssignmentInput<T extends string = string, S extends string = string> {
  readonly tasks: readonly T[];
  readonly slots: readonly S[];
  /** Integer units, e.g. cents. Called once per pair during construction. */
  readonly cost: (task: T, slot: S) => number | null;
}

export interface AssignmentPair<T extends string = string, S extends string = string> {
  readonly task: T;
  readonly slot: S;
  readonly cost: number;
}

export interface AssignmentSolution<T extends string = string, S extends string = string> {
  readonly status: "optimal";
  readonly cost: number;
  readonly pairs: readonly AssignmentPair<T, S>[];
  readonly verified: true;
}

export interface AssignmentConflict<T extends string = string, S extends string = string> {
  readonly status: "infeasible";
  readonly reason: string;
  /** These tasks collectively have fewer eligible slots than they need. */
  readonly conflict: { readonly tasks: readonly T[]; readonly slots: readonly S[] };
}

export type AssignmentResult<T extends string = string, S extends string = string> =
  | AssignmentSolution<T, S>
  | AssignmentConflict<T, S>;

export interface AssignmentOption<
  T extends string = string,
  S extends string = string,
> extends AssignmentSolution<T, S> {
  readonly slot: S;
  /** Change from the committed plan. Can be negative when replacing a lock. */
  readonly extraCost: number;
}

/** Minimum complete cost for one replacement under the specified move limit. */
export interface AssignmentCover<
  T extends string = string,
  S extends string = string,
> extends AssignmentOption<T, S> {
  readonly maxMoves: number;
  /** Displaced tasks in chain order, excluding the task whose slot disappeared. */
  readonly moves: readonly { readonly task: T; readonly from: S; readonly to: S }[];
}

export type AssignmentCertificate<T extends string = string, S extends string = string> =
  | AssignmentConflict<T, S>
  | (AssignmentSolution<T, S> & {
      readonly rowPrices: readonly number[];
      readonly slotPrices: readonly number[];
    });

export interface AssignmentPrice<S extends string = string> {
  readonly slot: S;
  readonly cost: number;
  readonly extraCost: number;
}

export interface AssignmentPlan<T extends string = string, S extends string = string> {
  solve(): AssignmentResult<T, S>;
  /** Export dual prices in input order, or the checked shortage for an infeasible model. */
  certificate(): AssignmentCertificate<T, S>;
  /** Independent branch sharing immutable rows, matching and locks until the first edit. */
  fork(): AssignmentPlan<T, S>;
  /** Reprice a pairing or forbid it with null. An infeasible edit leaves the plan unchanged. */
  setCost(task: T, slot: S, cost: number | null): AssignmentResult<T, S>;
  /** Exact complete-plan prices for all choices. Use preview to retrieve a witness. */
  prices(task: T): readonly AssignmentPrice<S>[];
  /** In input slot order. Replaces this task's lock and honors all others. */
  options(task: T): readonly AssignmentOption<T, S>[];
  /**
   * Remove this task's current slot everywhere, overriding only its own lock.
   * Preview the cheapest completion per replacement with at most maxMoves other
   * tasks moved. Sorted by total cost, fewest moves, then input slot order.
   * Requires a feasible plan and a nonnegative safe integer move limit.
   */
  cover(task: T, maxMoves: number): readonly AssignmentCover<T, S>[];
  /** Test a lock without committing it. */
  preview(task: T, slot: S): AssignmentResult<T, S>;
  /** Replace this task's lock only if the new assignment can be completed. */
  lock(task: T, slot: S): AssignmentResult<T, S>;
  unlock(task: T): AssignmentResult<T, S>;
  clear(): AssignmentResult<T, S>;
  /** An independent snapshot of active locks. */
  locks(): ReadonlyMap<T, S>;
}

type State<T extends string, S extends string> =
  | { match: Matching; result: AssignmentSolution<T, S> }
  | { match: null; result: AssignmentConflict<T, S> };
type Prices = { row: Float64Array; col: Float64Array };
type Matching = Prices & { chosen: Int32Array; owner: Int32Array };

function check(ok: boolean): asserts ok {
  if (!ok) throw new Error("Assignment certificate failed");
}

function index<K extends string>(keys: readonly K[], kind: string) {
  const ids = new Map<K, number>();
  keys.forEach((key, i) => {
    if (typeof key !== "string") throw new TypeError(kind + " IDs must be strings");
    if (ids.has(key)) throw new RangeError("Duplicate " + kind + " ID: " + key);
    ids.set(key, i);
  });
  return (key: K) => {
    const id = ids.get(key);
    if (id === undefined) throw new RangeError("Unknown " + kind + " ID: " + key);
    return id;
  };
}

/**
 * Minimum-cost assignment with persistent locks. All math uses integer units.
 * |cost| <= floor(Number.MAX_SAFE_INTEGER / (64 * (tasks.length + 1)^2))
 * keeps even intermediate sums of dual prices in the exact integer range.
 */
export function assignment<const T extends string, const S extends string>(
  input: AssignmentInput<T, S>,
): AssignmentPlan<T, S> {
  if (
    !input ||
    !Array.isArray(input.tasks) ||
    !Array.isArray(input.slots) ||
    typeof input.cost !== "function"
  ) {
    throw new TypeError("Expected task and slot arrays and a cost function");
  }
  const tasks = [...input.tasks],
    slots = [...input.slots];
  const n = tasks.length,
    m = slots.length;
  const taskId = index(tasks, "task"),
    slotId = index(slots, "slot");
  const limit = Math.floor(Number.MAX_SAFE_INTEGER / (64 * (n + 1) ** 2));
  let magnitude = 0;
  const costs = tasks.map((task) => {
    const row = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      const value = input.cost(task, slots[j]);
      if (value === null) {
        row[j] = Infinity;
        continue;
      }
      if (!Number.isSafeInteger(value) || Math.abs(value) > limit) {
        throw new RangeError(
          "Assignment costs must be integers between " + -limit + " and " + limit + ", or null",
        );
      }
      magnitude = Math.max(magnitude, Math.abs(value));
      row[j] = value || 0;
    }
    return row;
  });

  const free = new Int32Array(n).fill(-1);
  return session({ tasks, slots, taskId, slotId, limit, free }, costs, magnitude, free);
}

// Every write replaces the affected arrays. Forks share the immutable parts
// directly, with no parent link or edit history to retain.
function session<T extends string, S extends string>(
  model: {
    tasks: readonly T[];
    slots: readonly S[];
    taskId: (id: T) => number;
    slotId: (id: S) => number;
    limit: number;
    free: Int32Array;
  },
  costs: readonly Float64Array[],
  magnitude: number,
  locks: Int32Array,
  seed?: State<T, S>,
  base?: State<T, S>,
): AssignmentPlan<T, S> {
  const { tasks, slots, taskId, slotId, limit, free } = model;
  const n = tasks.length, m = slots.length;
  const eligible = (fixed: Int32Array, i: number, j: number) =>
    (fixed[i] < 0 || fixed[i] === j) && costs[i][j] !== Infinity;

  // A failed augmentation gives a Hall witness. Check it directly against
  // the original input, independently of the search that found it.
  function conflict(fixed: Int32Array, group: Set<number>): AssignmentConflict<T, S> {
    const neighbors = new Set<S>();
    for (const i of group) {
      for (let j = 0; j < m; j++) if (eligible(fixed, i, j)) neighbors.add(slots[j]);
    }
    check(group.size > neighbors.size);
    const ts = Object.freeze(Array.from(group, (i) => tasks[i]));
    const ss = Object.freeze([...neighbors]);
    return Object.freeze({
      status: "infeasible",
      reason:
        ts.length === 1
          ? ts[0] + " has no eligible slot."
          : ts.join(", ") + " need " + ts.length + " slots but can only use " + ss.join(", ") + ".",
      conflict: Object.freeze({ tasks: ts, slots: ss }),
    });
  }

  // Dual feasibility is independent of which tight edges a solution uses.
  // All options for a task share these checks, except for the forced row.
  function verifyRow(i: number, fixed: Int32Array, { row, col }: Prices) {
    const u = row[i], values = costs[i], slot = fixed[i];
    check(Number.isSafeInteger(u));
    if (slot >= 0) check(u + col[slot] <= values[slot]);
    else for (let j = 0; j < m; j++) check(u + col[j] <= values[j]);
  }

  function verifyPrices(fixed: Int32Array, prices: Prices, skip = -1) {
    for (const price of prices.col) check(Number.isSafeInteger(price) && price <= 0);
    for (let i = 0; i < n; i++) if (i !== skip) verifyRow(i, fixed, prices);
  }

  function certify(
    fixed: Int32Array,
    { chosen, owner, row, col }: Matching,
    previous?: readonly AssignmentPair<T, S>[],
  ): AssignmentSolution<T, S> {
    let total = 0,
      bound = 0;
    const pairs = tasks.map((task, i) => {
      const j = chosen[i];
      check(j >= 0 && j < m && owner[j] === i && eligible(fixed, i, j));
      const cost = costs[i][j];
      check(Number.isSafeInteger(row[i]) && row[i] + col[j] === cost);
      total += cost;
      bound += row[i];
      if (previous && previous[i].slot === slots[j] && previous[i].cost === cost) return previous[i];
      return Object.freeze({ task, slot: slots[j], cost });
    });
    for (let j = 0; j < m; j++) {
      check(owner[j] < 0 ? col[j] === 0 : chosen[owner[j]] === j);
      bound += col[j];
    }
    check(Number.isSafeInteger(total) && total === bound);
    return Object.freeze({ status: "optimal", cost: total, pairs: Object.freeze(pairs), verified: true });
  }

  // Rectangular Hungarian algorithm. Column m is a temporary starting vertex.
  function initial(): State<T, S> {
    const row = new Float64Array(n),
      col = new Float64Array(m + 1);
    const owner = new Int32Array(m + 1).fill(-1),
      prev = new Int32Array(m);
    const seen = new Uint8Array(m + 1),
      slack = new Float64Array(m);
    for (let root = 0; root < n; root++) {
      owner[m] = root;
      seen.fill(0);
      slack.fill(Infinity);
      let a = m;
      do {
        seen[a] = 1;
        const i = owner[a],
          values = costs[i],
          price = row[i];
        let b = -1,
          delta = Infinity;
        for (let j = 0; j < m; j++)
          if (!seen[j]) {
            const candidate = values[j] - price - col[j];
            if (candidate < slack[j]) {
              slack[j] = candidate;
              prev[j] = a;
            }
            if (slack[j] < delta) {
              delta = slack[j];
              b = j;
            }
          }
        if (b < 0) {
          const group = new Set<number>();
          for (let j = 0; j <= m; j++) if (seen[j]) group.add(owner[j]);
          return { result: conflict(free, group), match: null };
        }
        for (let j = 0; j <= m; j++) {
          if (seen[j]) {
            row[owner[j]] += delta;
            col[j] -= delta;
          } else slack[j] -= delta;
        }
        a = b;
      } while (owner[a] >= 0);
      while (a !== m) {
        owner[a] = owner[prev[a]];
        a = prev[a];
      }
    }
    const chosen = new Int32Array(n).fill(-1);
    for (let j = 0; j < m; j++) if (owner[j] >= 0) chosen[owner[j]] = j;
    const match = { row, col: col.slice(0, m), owner: owner.slice(0, m), chosen };
    verifyPrices(free, match);
    return { result: certify(free, match), match };
  }

  if (!seed) base = initial();
  let current = seed ?? base!;

  // Removing one slot forces a chain of displaced owners ending at a spare.
  // Every disjoint cycle or other chain could also be applied to the original
  // optimal plan, so none can reduce cost. Dropping them only saves moves.
  function cover(task: T, maxMoves: number): readonly AssignmentCover<T, S>[] {
    const q = taskId(task);
    if (!Number.isSafeInteger(maxMoves) || maxMoves < 0) {
      throw new RangeError("maxMoves must be a nonnegative safe integer");
    }
    if (!current.match || current.result.status !== "optimal") {
      throw new Error("Cover requires a feasible assignment");
    }
    const anchor = current.result;
    const { chosen, owner } = current.match;
    const absent = chosen[q],
      cap = Math.min(n - 1, maxMoves);
    if (m === n) return Object.freeze([]);

    // layer[k][s] prices freeing slot s in at most k other moves. Store a
    // successor only for strict improvements, preserving shorter equal paths.
    const layer = [Float64Array.from(owner, (i) => (i < 0 ? 0 : Infinity))];
    const via: Int32Array[] = [];
    for (let k = 1; k <= cap; k++) {
      const prev = layer[k - 1],
        price = prev.slice();
      const next = new Int32Array(m).fill(-1);
      let improved = false;
      for (let i = 0; i < n; i++) {
        if (i === q || locks[i] >= 0) continue;
        const s = chosen[i],
          row = costs[i];
        for (let t = 0; t < m; t++) {
          if (t === absent || t === s) continue;
          const candidate = row[t] - row[s] + prev[t];
          if (candidate < price[s]) {
            price[s] = candidate;
            next[s] = t;
            improved = true;
          }
        }
      }
      layer.push(price);
      via.push(next);
      if (!improved) break;
    }

    // Independent lower-bound certificate. Check the labels directly on
    // every allowed edge, with no reliance on the proposed successors. By
    // induction each label bounds every completion at that depth from below,
    // including infinity when there is no path. A fixed point covers all
    // remaining budgets. The actual assignments below must attain the bounds.
    const last = layer.length - 1;
    for (let s = 0; s < m; s++) {
      const i = owner[s];
      check(layer[0][s] === (i === -1 ? 0 : Infinity));
      for (let k = 1; k <= last; k++) {
        const bound = layer[k][s],
          prev = layer[k - 1];
        check(bound <= prev[s]);
        if (last < cap && k === last) check(bound === prev[s]);
        if (i < 0) {
          check(bound === 0);
          continue;
        }
        if (i === q || locks[i] >= 0) {
          check(bound === Infinity);
          continue;
        }
        for (let t = 0; t < m; t++) {
          if (t !== absent && costs[i][t] !== Infinity) {
            check(bound + costs[i][s] <= costs[i][t] + prev[t]);
          }
        }
      }
    }

    const answers: AssignmentCover<T, S>[] = [];
    for (let first = 0; first < m; first++) {
      const bound = layer[last][first];
      if (first === absent || costs[q][first] === Infinity || bound === Infinity) continue;
      const slotsByTask = chosen.slice();
      slotsByTask[q] = first;
      const moves: AssignmentCover<T, S>["moves"][number][] = [];
      let s = first,
        k = last;
      while (owner[s] >= 0) {
        const i = owner[s];
        check(i !== q && slotsByTask[i] === s && locks[i] < 0);
        while (k > 0 && via[k - 1][s] < 0) k--;
        check(k > 0);
        const t = via[--k][s];
        check(t !== s && t >= 0 && t < m);
        slotsByTask[i] = t;
        moves.push(Object.freeze({ task: tasks[i], from: slots[s], to: slots[t] }));
        s = t;
      }

      const used = new Uint8Array(m);
      let total = 0,
        changed = 0;
      const pairs = tasks.map((name, i) => {
        const j = slotsByTask[i],
          cost = costs[i][j];
        check(!used[j] && j !== absent && Number.isSafeInteger(cost));
        check(i === q ? j === first : eligible(locks, i, j));
        used[j] = 1;
        total += cost;
        if (j === chosen[i]) return anchor.pairs[i];
        if (i !== q) changed++;
        return Object.freeze({ task: name, slot: slots[j], cost });
      });
      const extraCost = total - anchor.cost;
      check(changed === moves.length && changed <= cap && Number.isSafeInteger(total));
      check(extraCost === costs[q][first] - costs[q][absent] + bound);
      // A strictly larger lower bound with one fewer move certifies the tie break.
      if (changed > 0) check(layer[changed - 1][first] > bound);
      answers.push(
        Object.freeze({
          status: "optimal",
          verified: true,
          slot: slots[first],
          cost: total,
          extraCost,
          maxMoves,
          pairs: Object.freeze(pairs),
          moves: Object.freeze(moves),
        }),
      );
    }
    // Stable sort retains input slot order for the final tie.
    answers.sort((a, b) => a.cost - b.cost || a.moves.length - b.moves.length);
    return Object.freeze(answers);
  }

  // Removing a task makes its old slot a destination. The best completion
  // after taking slot j moves displaced owners along a shortest path from j
  // to that destination. A spare slot can hand its vacancy to any other slot
  // at zero actual cost. Use one reverse Dijkstra pass for all choices.
  function alternatives(q: number, old: Matching) {
    check(current.result.status === "optimal");
    const previousPairs = current.result.pairs;
    // Spare slots have identical outgoing edges. Collapse them to vertex m,
    // retaining the actual destination for the one move into a vacancy.
    const spare: number[] = [];
    for (let j = 0; j < m; j++) if (old.owner[j] < 0) spare.push(j);
    const d = new Float64Array(m + 1).fill(Infinity),
      next = new Int32Array(m + 1).fill(-1);
    // Only unsettled, movable owners can still improve. Compact that
    // list while choosing the next vertex, breaking ties by task index.
    const pending = new Int32Array(n);
    let count = 0;
    for (let i = 0; i < n; i++) if (i !== q && locks[i] < 0) pending[count++] = i;
    let t = old.chosen[q], spareDone = spare.length === 0;
    d[t] = 0;
    for (;;) {
      const offset = t === m ? d[t] : d[t] - old.col[t];
      if (t === m) {
        spareDone = true;
        for (const j of spare) {
          d[j] = offset;
          next[j] = next[m];
        }
      } else if (!spareDone && offset < d[m]) {
        d[m] = offset;
        next[m] = t;
      }

      let pick = -1, best = Infinity;
      for (let k = 0; k < count; k++) {
        const i = pending[k], s = old.chosen[i];
        if (t === m) {
          for (const j of spare) {
            const value = offset + costs[i][j] - old.row[i];
            if (value < d[s]) {
              d[s] = value;
              next[s] = j;
            }
          }
        } else {
          const value = offset + costs[i][t] - old.row[i];
          if (value < d[s]) {
            d[s] = value;
            next[s] = t;
          }
        }
        if (d[s] < best || (d[s] === best && pick >= 0 && i < pending[pick])) {
          best = d[s];
          pick = k;
        }
      }
      if (!spareDone && d[m] < best) {
        t = m;
      } else if (pick >= 0) {
        t = old.chosen[pending[pick]];
        pending[pick] = pending[--count];
      } else break;
    }

    // Subtract shortest distances to make every selected path tight. Prices
    // are shifted so spare slots stay at zero. An unreachable component keeps
    // its relative prices and sits at least 2C below every reachable slot.
    const col = new Float64Array(m),
      row = new Float64Array(n);
    let top = -Infinity,
      bottom = Infinity;
    for (let j = 0; j < m; j++)
      if (d[j] !== Infinity) {
        col[j] = old.col[j] - d[j];
        top = Math.max(top, col[j]);
        bottom = Math.min(bottom, col[j]);
      }
    let compress = false;
    for (let j = 0; j < m; j++) {
      if (d[j] === Infinity) col[j] = bottom - 2 * magnitude + old.col[j];
      col[j] -= top;
      if (col[j] < -2 * magnitude) compress = true;
    }
    // Bound prices across arbitrarily many edits. No constraint compares
    // prices by more than 2C, so larger adjacent gaps can be compressed.
    if (compress) {
      const order = Array.from(new Set(col)).sort((a, b) => b - a);
      const compressed = new Map<number, number>();
      let value = 0,
        previous = 0;
      for (const price of order) {
        value -= Math.min(2 * magnitude, previous - price);
        compressed.set(price, value);
        previous = price;
      }
      for (let j = 0; j < m; j++) col[j] = compressed.get(col[j])!;
    }
    for (let i = 0; i < n; i++) row[i] = costs[i][old.chosen[i]] - col[old.chosen[i]];
    verifyPrices(locks, { row, col }, q);

    function choose(slot: number, fixed: Int32Array) {
      const chosen = old.chosen.slice(),
        owner = old.owner.slice();
      let j = slot,
        i = q,
        moves = 0;
      do {
        check(j >= 0 && j < m && ++moves <= n + 1);
        const displaced = old.owner[j];
        owner[j] = i;
        if (i >= 0) chosen[i] = j;
        i = displaced;
        j = next[j];
      } while (i !== q);
      const prices = row.slice();
      prices[q] = costs[q][slot] - col[slot];
      const match = { row: prices, col, chosen, owner };
      // A forced row has just one eligible edge, checked by certify.
      // For an unlocked row all eligible edges need the dual check.
      if (fixed[q] < 0) verifyRow(q, fixed, match);
      return { match, result: certify(fixed, match, previousPairs) };
    }

    // A tight, acyclic successor path to the released slot witnesses
    // each price without constructing a separate n-pair plan per slot.
    function prices(): readonly AssignmentPrice<S>[] {
      const root = old.chosen[q];
      const mark = new Uint8Array(m);
      mark[root] = 2;
      for (let s = 0; s < m; s++) {
        if (d[s] === Infinity) {
          // These owners have no exit from the unreachable set. Taking any
          // of their slots would leave fewer slots than owners.
          const i = old.owner[s];
          check(i >= 0 && i !== q);
          for (let j = 0; j < m; j++) if (eligible(locks, i, j)) check(d[j] === Infinity);
          continue;
        }
        let t = s;
        while (!mark[t]) {
          mark[t] = 1;
          const i = old.owner[t], j = next[t];
          check(j >= 0 && j < m && d[j] !== Infinity);
          if (i < 0) check(col[t] === 0 && col[j] === 0);
          else check(eligible(locks, i, j) && row[i] + col[j] === costs[i][j]);
          t = j;
        }
        check(mark[t] === 2);
        for (let j = s; mark[j] === 1; j = next[j]) mark[j] = 2;
      }
      const answers: AssignmentPrice<S>[] = [];
      const total = previousPairs.reduce((sum, pair) => sum + pair.cost, 0);
      for (let j = 0; j < m; j++) {
        if (d[j] === Infinity || costs[q][j] === Infinity) continue;
        const extraCost = costs[q][j] - col[j] - row[q];
        check(Number.isSafeInteger(total + extraCost));
        answers.push(Object.freeze({ slot: slots[j], cost: total + extraCost, extraCost }));
      }
      return Object.freeze(answers);
    }

    return {
      prices,
      possible: (slot: number) => d[slot] !== Infinity && costs[q][slot] !== Infinity,
      release() {
        let best = old.chosen[q];
        for (let j = 0; j < m; j++) {
          if (d[j] !== Infinity && costs[q][j] - col[j] < costs[q][best] - col[best]) best = j;
        }
        return best;
      },
      choose,
      explain(fixed: Int32Array) {
        // Only report tasks reached by trying to displace this slot's owner.
        // Other disconnected components cannot explain this failure.
        const group = new Set([q]);
        for (const task of group) {
          for (let j = 0; j < m; j++)
            if (eligible(fixed, task, j)) {
              check(old.owner[j] >= 0);
              group.add(old.owner[j]);
            }
        }
        return conflict(fixed, group);
      },
    };
  }

  // Hovering over candidate slots reuses the distances and common certificate.
  let cache: { task: number; choices: ReturnType<typeof alternatives> } | undefined;
  function query(task: number, old: Matching) {
    if (cache?.task !== task) cache = { task, choices: alternatives(task, old) };
    return cache.choices;
  }

  function edit(i: number, j: number, commit: boolean): AssignmentResult<T, S> {
    if (locks[i] === j) return current.result;
    const fixed = locks.slice();
    fixed[i] = j;
    if (!current.match) {
      return conflict(fixed, new Set(current.result.conflict.tasks.map(taskId)));
    }
    const choices = query(i, current.match);
    if (j >= 0 && !choices.possible(j)) return choices.explain(fixed);
    const updated = choices.choose(j < 0 ? choices.release() : j, fixed);
    if (commit) {
      current = updated;
      locks = fixed;
      cache = undefined;
    }
    return updated.result;
  }

  function setCost(task: T, slot: S, value: number | null): AssignmentResult<T, S> {
    const i = taskId(task), j = slotId(slot);
    if (value !== null && (!Number.isSafeInteger(value) || Math.abs(value) > limit)) {
      throw new RangeError("Assignment cost outside the safe integer range");
    }
    const price = value === null ? Infinity : value || 0;
    if (costs[i][j] === price) return current.result;

    const oldCosts = costs, oldMagnitude = magnitude;
    const rows = costs.slice();
    rows[i] = rows[i].slice();
    rows[i][j] = price;
    costs = rows;
    if (value !== null) magnitude = Math.max(magnitude, Math.abs(value));

    let accepted = false;
    try {
      let updated = current;
      const old = current.match;
      if (!old) {
        // Only a newly feasible edge can repair an infeasible initial graph.
        updated = initial();
      } else if (old.chosen[i] !== j && (locks[i] >= 0 || price >= old.row[i] + old.col[j])) {
        // No primal entry changed. This is the only dual inequality that
        // could have changed, so the original certificate still holds.
      } else if (locks[i] >= 0 && price === Infinity) {
        return conflict(locks, new Set([i]));
      } else if (old.chosen[i] === j && price < Infinity && (locks[i] >= 0 || price < oldCosts[i][j])) {
        // The chosen edge got cheaper, or is the only allowed edge.
        const row = old.row.slice();
        row[i] = price - old.col[j];
        const match = { ...old, row };
        check(row[i] + old.col[j] === price && (locks[i] >= 0 || row[i] <= old.row[i]));
        updated = { match, result: certify(locks, match, current.result.pairs) };
      } else {
        // Releasing the changed row leaves the other rows' duals valid.
        // One alternating-path calculation finds the best new completion.
        const choices = alternatives(i, old);
        const best = choices.release();
        if (!choices.possible(best)) return choices.explain(locks);
        updated = choices.choose(best, locks);
      }
      if (!updated.match) return updated.result;
      current = updated;
      base = locks === free ? current : undefined;
      cache = undefined;
      accepted = true;
      return current.result;
    } finally {
      if (!accepted) {
        costs = oldCosts;
        magnitude = oldMagnitude;
      }
    }
  }

  return {
    solve: () => current.result,
    certificate() {
      if (!current.match) return current.result;
      return Object.freeze({
        ...current.result,
        rowPrices: Object.freeze(Array.from(current.match.row)),
        slotPrices: Object.freeze(Array.from(current.match.col)),
      });
    },
    fork: () => session(model, costs, magnitude, locks, current, base),
    setCost,
    prices(task) {
      const i = taskId(task);
      return current.match ? query(i, current.match).prices() : Object.freeze([]);
    },
    cover,
    preview: (task, slot) => edit(taskId(task), slotId(slot), false),
    lock: (task, slot) => edit(taskId(task), slotId(slot), true),
    unlock: (task) => edit(taskId(task), -1, true),
    clear() {
      current = base ??= initial();
      locks = free;
      cache = undefined;
      return current.result;
    },
    locks() {
      const snapshot = new Map<T, S>();
      for (let i = 0; i < n; i++) if (locks[i] >= 0) snapshot.set(tasks[i], slots[locks[i]]);
      return snapshot;
    },
    options(task) {
      const i = taskId(task);
      if (!current.match || current.result.status !== "optimal") return Object.freeze([]);
      const choices = query(i, current.match),
        fixed = locks.slice();
      const result: AssignmentOption<T, S>[] = [];
      for (let j = 0; j < m; j++)
        if (choices.possible(j)) {
          fixed[i] = j;
          const plan = choices.choose(j, fixed).result;
          result.push(
            Object.freeze({ ...plan, slot: slots[j], extraCost: plan.cost - current.result.cost }),
          );
        }
      return Object.freeze(result);
    },
  };
}
