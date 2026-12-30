/** One recipient of interchangeable units. gains[0] is the first unit's value. */
export interface AllocationItem<Id extends string = string> {
  readonly id: Id;
  /** Nonincreasing, signed safe integers. Capacity is gains.length. */
  readonly gains: readonly number[];
  /** Required units, included in both the budget and the objective. Defaults to zero. */
  readonly min?: number;
}

export interface BudgetRange {
  readonly min: number;
  readonly max: number;
}

export interface AllocationResult {
  readonly budget: number;
  /** Counts in input order, including each recipient's minimum. */
  readonly amounts: readonly number[];
  readonly value: number;
  /** Change in value when spending one more unit, or null at capacity. */
  readonly marginal: number | null;
  /** Value of the last optional unit, or null at the minimum budget. */
  readonly last: number | null;
  readonly range: BudgetRange;
  readonly verified: true;
}

export interface AllocationPlan<Id extends string = string> {
  readonly range: BudgetRange;
  /** Spend exactly budget units, even when remaining gains are negative. */
  solve(budget: number): AllocationResult;
  /** Evaluate a different budget without moving the solve cursor. */
  preview(budget: number): AllocationResult;
  /** Signed changes from one budget to another, in input order. */
  impact(
    from: number,
    to: number,
  ): {
    readonly deltaValue: number;
    readonly deltaAmounts: readonly number[];
  };
  /** Recipients affected by a one-unit increase or decrease, respectively. */
  explain(budget: number): { readonly next: Id | null; readonly last: Id | null };
}

interface Row<Id> {
  id: Id;
  min: number;
  prefix: Float64Array;
}

function integer(x: number, label: string): number {
  if (typeof x !== "number") throw new TypeError(`${label} must be a number`);
  if (!Number.isSafeInteger(x)) throw new RangeError(`${label} must be a safe integer`);
  return x === 0 ? 0 : x;
}

// Independent of the sorted offers and cursor. For diminishing returns, any
// improvement would have to exchange a removable unit for a better next unit.
// The two endpoint prices certify that no such exchange exists.
function check(
  rows: Row<string>[],
  amounts: number[],
  budget: number,
  value: number,
  last: number | null,
  marginal: number | null,
): void {
  let used = 0,
    total = 0,
    lowest = Infinity,
    highest = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    const { min, prefix } = rows[i];
    const x = amounts[i];
    if (!Number.isInteger(x) || x < min || x >= prefix.length) {
      throw new Error("Allocation failed recipient bounds check");
    }
    used += x;
    total += prefix[x];
    if (x > min) lowest = Math.min(lowest, prefix[x] - prefix[x - 1]);
    if (x + 1 < prefix.length) highest = Math.max(highest, prefix[x + 1] - prefix[x]);
  }
  if (
    used !== budget ||
    total !== value ||
    highest > lowest ||
    (last ?? Infinity) !== lowest ||
    (marginal ?? -Infinity) !== highest
  ) {
    throw new Error("Allocation failed objective or exchange check");
  }
}

/**
 * Maximize total gain by distributing an exact integer budget. Equal gains
 * favor earlier recipients. All snapshots are frozen. Input is copied.
 *
 * Throws TypeError for malformed shapes and RangeError for duplicate IDs,
 * increasing gains, invalid integers, budgets outside the inclusive range,
 * or a sum of absolute gains exceeding Number.MAX_SAFE_INTEGER.
 */
export function allocation<const Id extends string>(
  items: readonly AllocationItem<Id>[],
): AllocationPlan<Id> {
  if (!Array.isArray(items)) throw new TypeError("Expected an array of recipients");
  const seen = new Set<string>();
  const rows: Row<Id>[] = [];
  const offers: { owner: number; gain: number }[] = [];
  let minimum = 0,
    baseValue = 0,
    magnitude = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item.id !== "string" || !Array.isArray(item.gains)) {
      throw new TypeError(`items[${i}] needs a string id and a gains array`);
    }
    const { id, gains } = item;
    if (seen.has(id)) throw new RangeError(`Duplicate recipient: ${id}`);
    seen.add(id);
    const min = integer(item.min === undefined ? 0 : item.min, `${id}.min`);
    if (min < 0 || min > gains.length) throw new RangeError(`Invalid minimum for ${id}`);
    const prefix = new Float64Array(gains.length + 1);
    let previous = Infinity;
    for (let j = 0; j < gains.length; j++) {
      const gain = integer(gains[j], `${id}.gains[${j}]`);
      if (gain > previous) throw new RangeError(`${id}.gains must be nonincreasing`);
      previous = gain;
      magnitude += Math.abs(gain);
      if (!Number.isSafeInteger(magnitude)) throw new RangeError("Unsafe sum of absolute gains");
      prefix[j + 1] = prefix[j] + gain;
      if (j >= min) offers.push({ owner: i, gain });
    }
    minimum += min;
    baseValue += prefix[min];
    rows.push({ id, min, prefix });
  }
  // Stable sort preserves input order for ties, including equal units within
  // one row. Every prefix therefore respects each recipient's unit order.
  offers.sort((a, b) => b.gain - a.gain);
  // Compact the sorted sequence so large cursor jumps read contiguous data
  // and the plan doesn't retain a heap object per optional unit.
  const owners = new Uint32Array(offers.length);
  const prices = new Float64Array(offers.length);
  for (let k = 0; k < offers.length; k++) {
    owners[k] = offers[k].owner;
    prices[k] = offers[k].gain;
  }
  const range = Object.freeze({ min: minimum, max: minimum + offers.length });
  let current: AllocationResult | undefined;

  function position(budget: number): number {
    const k = integer(budget, "budget") - minimum;
    if (k < 0 || k > prices.length) {
      throw new RangeError(`Budget must be within [${range.min}, ${range.max}]`);
    }
    return k;
  }

  function preview(budget: number): AllocationResult {
    const target = position(budget);
    if (current?.budget === budget) return current;
    const amounts = current ? Array.from(current.amounts) : rows.map((row) => row.min);
    let value = current?.value ?? baseValue;
    const cursor = (current?.budget ?? minimum) - minimum;
    for (let k = cursor; k < target; k++) {
      amounts[owners[k]]++;
      value += prices[k];
    }
    for (let k = cursor - 1; k >= target; k--) {
      amounts[owners[k]]--;
      value -= prices[k];
    }
    const last = prices[target - 1] ?? null;
    const marginal = prices[target] ?? null;
    check(rows, amounts, budget, value, last, marginal);
    return Object.freeze({
      budget,
      amounts: Object.freeze(amounts),
      value,
      marginal,
      last,
      range,
      verified: true,
    });
  }

  return Object.freeze({
    range,
    solve(budget: number) {
      current = preview(budget);
      return current;
    },
    preview,
    impact(from: number, to: number) {
      const a = preview(from),
        b = preview(to);
      const deltaAmounts = b.amounts.map((amount, i) => amount - a.amounts[i]);
      return Object.freeze({ deltaValue: b.value - a.value, deltaAmounts: Object.freeze(deltaAmounts) });
    },
    explain(budget: number) {
      const k = position(budget);
      return Object.freeze({
        next: k < prices.length ? rows[owners[k]].id : null,
        last: k > 0 ? rows[owners[k - 1]].id : null,
      });
    },
  });
}
