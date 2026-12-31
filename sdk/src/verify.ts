/** Trusted input, supplied separately from the serialized certificate. */
export interface AssignmentVerificationModel {
  readonly kind?: "assignment";
  readonly tasks: readonly string[];
  readonly slots: readonly string[];
  readonly costs: readonly (readonly (number | null)[])[];
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k));
}

function index(ids: unknown): Map<string, number> | null {
  if (!Array.isArray(ids)) return null;
  const result = new Map<string, number>();
  for (const id of ids) {
    if (typeof id !== "string" || result.has(id)) return null;
    result.set(id, result.size);
  }
  return result;
}

function prices(values: unknown, length: number): bigint[] | null {
  if (!Array.isArray(values) || values.length !== length) return null;
  const result = [];
  for (const x of values) {
    if (!Number.isSafeInteger(x)) return null;
    result.push(BigInt(x));
  }
  return result;
}

/**
 * Check an assignment optimum or a Hall shortage against the caller's model
 * and active locks. No solver state or floating-point sums are used.
 * Only the mathematical claim is checked. Treat free-form reason text as untrusted.
 */
export function verifyAssignment(
  model: AssignmentVerificationModel,
  locks: readonly (readonly [string, string])[],
  proof: unknown,
): boolean {
  if (!model || !Array.isArray(locks)) return false;
  const keys = ["tasks", "slots", "costs"];
  if (model.kind === "assignment") keys.push("kind");
  if (!fields(model, keys)) return false;

  const tasks = index(model.tasks), slots = index(model.slots);
  const { costs } = model;
  if (!tasks || !slots || !Array.isArray(costs) || costs.length !== tasks.size) return false;
  for (const row of costs) {
    if (!Array.isArray(row) || row.length !== slots.size) return false;
    for (const c of row) if (c !== null && !Number.isSafeInteger(c)) return false;
  }
  const pins = new Map<number, number>();
  for (const pair of locks) {
    if (!Array.isArray(pair) || pair.length !== 2) return false;
    const i = tasks.get(pair[0]), j = slots.get(pair[1]);
    if (i === undefined || j === undefined || pins.has(i)) return false;
    pins.set(i, j);
  }
  const allowed = (i: number, j: number) =>
    costs[i][j] !== null && (!pins.has(i) || pins.get(i) === j);

  if (fields(proof, ["status", "reason", "conflict"])) {
    if (proof.status !== "infeasible" || typeof proof.reason !== "string" ||
        !fields(proof.conflict, ["tasks", "slots"])) return false;
    const group = index(proof.conflict.tasks), neighbors = index(proof.conflict.slots);
    if (!group || !neighbors || group.size <= neighbors.size) return false;
    const actual = new Set<string>();
    for (const task of group.keys()) {
      const i = tasks.get(task);
      if (i === undefined) return false;
      for (let j = 0; j < slots.size; j++) if (allowed(i, j)) actual.add(model.slots[j]);
    }
    return actual.size === neighbors.size && [...actual].every((s) => neighbors.has(s));
  }

  if (!fields(proof, ["status", "cost", "pairs", "verified", "rowPrices", "slotPrices"]) ||
      proof.status !== "optimal" || proof.verified !== true ||
      typeof proof.cost !== "number" || !Number.isSafeInteger(proof.cost) ||
      !Array.isArray(proof.pairs) || proof.pairs.length !== tasks.size) return false;
  const seen = new Set<number>(), used = new Set<number>();
  let total = 0n;
  for (const pair of proof.pairs) {
    if (!fields(pair, ["task", "slot", "cost"]) ||
        typeof pair.task !== "string" || typeof pair.slot !== "string") return false;
    const i = tasks.get(pair.task), j = slots.get(pair.slot);
    if (i === undefined || j === undefined || seen.has(i) || used.has(j) ||
        !allowed(i, j) || pair.cost !== costs[i][j]) return false;
    seen.add(i);
    used.add(j);
    total += BigInt(costs[i][j]!);
  }
  if (total !== BigInt(proof.cost)) return false;

  // For any feasible matching, summing the row inequalities counts every row
  // and a subset of nonpositive slot prices. Including all slots gives a
  // lower bound. Equality with the feasible plan establishes optimality.
  const u = prices(proof.rowPrices, tasks.size), v = prices(proof.slotPrices, slots.size);
  if (!u || !v) return false;
  let bound = 0n;
  for (const price of v) {
    if (price > 0n) return false;
    bound += price;
  }
  for (let i = 0; i < u.length; i++) {
    bound += u[i];
    for (let j = 0; j < v.length; j++) {
      if (allowed(i, j) && u[i] + v[j] > BigInt(costs[i][j]!)) return false;
    }
  }
  return bound === total;
}
