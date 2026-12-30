/** An optional activity using one shared resource over [start, end). */
export interface Activity<Id extends string = string> {
  readonly id: Id;
  readonly start: number;
  readonly end: number;
  readonly value: number;
}

export interface ScheduleResult<Id extends string = string> {
  readonly status: "optimal";
  readonly ids: readonly Id[];
  readonly value: number;
  readonly verified: true;
}

export interface ScheduleConflict<Id extends string = string> {
  readonly status: "infeasible";
  readonly conflict: readonly Id[];
  readonly reason: string;
}

export interface ScheduleOption<Id extends string = string> {
  readonly id: Id;
  /** Total value if this activity must be included. */
  readonly value: number;
  /** How much value this requirement would sacrifice. */
  readonly loss: number;
}

export interface SchedulePlan<Id extends string = string> {
  solve(): ScheduleResult<Id>;
  /** Cost every feasible unlocked choice, in input order. */
  options(): readonly ScheduleOption<Id>[];
  preview(id: Id): ScheduleResult<Id> | ScheduleConflict<Id>;
  /** Propose the smallest set of unlocks that permits id. No mutation. */
  repair(id: Id): { readonly release: readonly Id[]; readonly result: ScheduleResult<Id> };
  /** Failed locks leave the previous schedule intact. */
  lock(id: Id): ScheduleResult<Id> | ScheduleConflict<Id>;
  unlock(id: Id): ScheduleResult<Id>;
  locks(): readonly Id[];
  clear(): ScheduleResult<Id>;
}

interface Edge<Id> {
  id: Id;
  from: number;
  to: number;
  value: number;
}

/**
 * Maximize the value of non-overlapping activities. Start, end and value
 * are safe integers. Adjacent activities are compatible. Ties keep the
 * earlier finish, then input order. A locked activity is always required.
 */
export function schedule<const Id extends string>(activities: readonly Activity<Id>[]): SchedulePlan<Id> {
  if (!Array.isArray(activities)) throw new TypeError("Expected activities");
  let magnitude = 0;
  const times = new Set<number>();
  const items = Array.from(activities, (item) => {
    if (!item || typeof item.id !== "string") throw new TypeError("Expected a string id");
    const { id, start, end, value } = item;
    if (![start, end, value].every(Number.isSafeInteger) || start >= end) {
      throw new RangeError("Use safe integers and start < end for " + id);
    }
    magnitude += Math.abs(value);
    if (!Number.isSafeInteger(magnitude)) throw new RangeError("Unsafe sum of absolute values");
    times.add(start).add(end);
    return { id, start, end, value };
  });
  const index = new Map(
    Array.from(times)
      .sort((a, b) => a - b)
      .map((t, i) => [t, i]),
  );
  const n = Math.max(1, times.size);
  const all = new Map<Id, Edge<Id>>();
  for (const { id, start, end, value } of items) {
    if (all.has(id)) throw new RangeError("Duplicate activity: " + id);
    all.set(id, { id, from: index.get(start)!, to: index.get(end)!, value });
  }
  function lookup(id: Id) {
    const e = all.get(id);
    if (!e) throw new RangeError("Unknown activity: " + id);
    return e;
  }
  const byEnd = [...all.values()].sort((a, b) => a.to - b.to);
  const byStart = [...all.values()].sort((a, b) => b.from - a.from);
  type E = Edge<Id>;

  // Timestamps form a DAG. Waiting is free. Once two longest-path sweeps
  // are available, forcing e costs a prefix lookup and a suffix lookup.
  function compile(fixed: ReadonlySet<E>) {
    const occupied = new Int32Array(n);
    let required = 0;
    for (const e of fixed) {
      required += e.value;
      occupied[e.from]++;
      occupied[e.to]--;
    }
    const busy = new Int32Array(n);
    let count = 0;
    for (let i = 1; i < n; i++) {
      count += occupied[i - 1];
      if (count > 1) throw new Error("Overlapping locks");
      busy[i] = busy[i - 1] + count;
    }
    const free = (e: E) => busy[e.to] === busy[e.from];
    const left = new Float64Array(n),
      right = new Float64Array(n);
    const prev: (E | undefined)[] = [],
      next: (E | undefined)[] = [];
    let j = 0;
    for (let t = 1; t < n; t++) {
      left[t] = left[t - 1];
      while (byEnd[j]?.to === t) {
        const e = byEnd[j++];
        if (free(e) && left[e.from] + e.value > left[t]) {
          left[t] = left[e.from] + e.value;
          prev[t] = e;
        }
      }
    }
    j = 0;
    for (let t = n - 2; t >= 0; t--) {
      right[t] = right[t + 1];
      while (byStart[j]?.from === t) {
        const e = byStart[j++];
        if (free(e) && right[e.to] + e.value > right[t]) {
          right[t] = right[e.to] + e.value;
          next[t] = e;
        }
      }
    }
    // Verify both sets of potential differences. They upper-bound every
    // admissible path. Tight predecessor and successor arcs attain the bounds.
    if (right[0] !== left[n - 1]) throw new Error("Mismatched schedule bounds");
    for (let t = 1; t < n; t++) {
      const p = prev[t],
        q = next[t - 1];
      if (
        left[t] < left[t - 1] ||
        right[t - 1] < right[t] ||
        left[t] !== (p ? left[p.from] + p.value : left[t - 1]) ||
        right[t - 1] !== (q ? right[q.to] + q.value : right[t])
      ) {
        throw new Error("Invalid schedule path");
      }
    }
    const choices: ScheduleOption<Id>[] = [];
    const optimum = required + left[n - 1];
    for (const e of all.values()) {
      if (!free(e)) continue;
      if (left[e.to] - left[e.from] < e.value || right[e.from] - right[e.to] < e.value) {
        throw new Error("Invalid schedule bound");
      }
      const value = required + left[e.from] + e.value + right[e.to];
      choices.push(Object.freeze({ id: e.id, value, loss: optimum - value }));
    }
    function read(): ScheduleResult<Id> {
      const path = new Set(fixed);
      for (let t = n - 1; t > 0; ) {
        const e = prev[t];
        if (e) path.add(e);
        t = e ? e.from : t - 1;
      }
      let value = 0,
        end = 0;
      const ids: Id[] = [];
      for (const e of byEnd)
        if (path.has(e)) {
          if (e.from < end) throw new Error("Invalid overlapping schedule");
          ids.push(e.id);
          end = e.to;
          value += e.value;
        }
      if (value !== optimum || ids.length !== path.size) throw new Error("Schedule failed verification");
      return Object.freeze({ status: "optimal", value, ids: Object.freeze(ids), verified: true });
    }
    return { fixed, result: read(), choices: Object.freeze(choices) };
  }
  let state = compile(new Set());
  const blockers = (e: E) =>
    [...state.fixed].filter((x) => x !== e && x.from < e.to && e.from < x.to).map((x) => x.id);
  const conflict = (ids: Id[]): ScheduleConflict<Id> =>
    Object.freeze({
      status: "infeasible",
      conflict: Object.freeze(ids),
      reason: "Overlaps locked activities: " + ids.join(", "),
    });
  // The two sweeps price all choices. Materialize just the requested
  // witness with the same forward tie rule that a commit uses.
  let staged: { edge: E; plan: ReturnType<typeof compile> } | undefined;
  function stage(e: E) {
    if (staged?.edge !== e) {
      const plan = compile(new Set(state.fixed).add(e));
      if (plan.result.value !== state.choices.find((x) => x.id === e.id)?.value) {
        throw new Error("Preview differs from sensitivity bound");
      }
      staged = { edge: e, plan };
    }
    return staged.plan;
  }
  function commit(fixed: Set<E>) {
    staged = undefined;
    state = compile(fixed);
    return state.result;
  }
  return Object.freeze({
    solve: () => state.result,
    options: () => state.choices,
    locks: () => Object.freeze([...state.fixed].map((e) => e.id)),
    preview(id: Id) {
      const e = lookup(id);
      if (state.fixed.has(e)) return state.result;
      const ids = blockers(e);
      return ids.length ? conflict(ids) : stage(e).result;
    },
    lock(id: Id) {
      const e = lookup(id);
      if (state.fixed.has(e)) return state.result;
      const ids = blockers(e);
      if (ids.length) return conflict(ids);
      state = stage(e);
      staged = undefined;
      return state.result;
    },
    unlock(id: Id) {
      const fixed = new Set(state.fixed);
      return fixed.delete(lookup(id)) ? commit(fixed) : state.result;
    },
    clear: () => commit(new Set()),
    repair(id: Id) {
      const e = lookup(id);
      const release = Object.freeze(blockers(e));
      const fixed = new Set(state.fixed);
      for (const x of release) fixed.delete(lookup(x));
      return Object.freeze({ release, result: compile(fixed.add(e)).result });
    },
  });
}
