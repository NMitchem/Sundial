// The same question for a general integer solver, written out on its own.
// One 0/1 variable per permitted change, at most one of them used. First the
// cheapest change, then the cheapest repair under a change at that price.
import loadHighs from "highs";

const highs = await loadHighs(), INF = highs.infinity;

export function generalUnlock(c, question, edits) {
  const start = c.from ?? Math.min(...c.absent.map((a) => a[1])), N = c.nurses.length, S = c.shifts.length, open = c.days - start;
  const x = (n, d, s) => (n * open + d - start) * S + s, E = N * open * S, size = E + edits.length;
  const lower = Array(size).fill(0), upper = Array(size).fill(1), rows = [], paid = Array(size).fill(0);
  let base = 0;
  const add = (terms, lo, up) => rows.push({ terms, lo, up });
  const day = (n, d) => Array.from({ length: S }, (_, s) => [x(n, d, s), 1]);
  const worked = (n, d) => (d >= 0 ? c.roster[n][d] !== null : -d <= c.nurses[n].run);
  const relaxes = (field, value) => edits.flatMap((e, i) => (String(e[field]) === String(value) ? [[E + i, -1]] : []));
  for (const [n, d] of c.absent) for (let s = 0; s < S; s++) upper[x(n, d, s)] = 0;
  for (let n = 0; n < N; n++) {
    const { maxRun, maxShifts, last } = c.nurses[n];
    let before = c.nurses[n].worked;
    for (let d = 0; d < start; d++) before += worked(n, d) ? 1 : 0;
    add([...Array.from({ length: open }, (_, i) => day(n, start + i)).flat(), ...relaxes("extraShift", n)], -INF, maxShifts - before);
    for (let d = start; d < c.days; d++) {
      add(day(n, d), 0, 1);
      for (const [a, b] of c.forbidden) {
        if (d > start) add([[x(n, d - 1, a), 1], [x(n, d, b), 1]], -INF, 1);
        else if ((d ? c.roster[n][d - 1] : last) === a) upper[x(n, d, b)] = 0;
      }
      // One day too many needs the change. Two too many is never allowed.
      for (const [length, slack] of [[maxRun + 1, relaxes("extraDayInARow", n)], [maxRun + 2, []]]) {
        const window = Array.from({ length }, (_, i) => d - i), past = window.filter((e) => e < start && worked(n, e)).length;
        add([...window.filter((e) => e >= start).flatMap((e) => day(n, e)), ...slack], -INF, length - 1 - past);
      }
      const was = c.roster[n][d];
      if (c.absent.some(([m, e]) => m === n && e === d)) continue;
      const price = c.price ? c.price[n][d] : (was === null ? 2 : 1) + (d % 7 > 4 ? 1 : 0);
      if (was !== null) base += price;
      for (let s = 0; s < S; s++) paid[x(n, d, s)] = was === null ? price : s === was ? -price : 0;
    }
  }
  for (let d = start; d < c.days; d++)
    for (let s = 0; s < S; s++) add([...c.nurses.map((_, n) => [x(n, d, s), 1]), ...relaxes("leaveShort", [d, s]).map(([j]) => [j, 1])], c.need[d][s], INF);
  add(edits.map((_, i) => [E + i, 1]), 0, 1);
  const spend = Array(size).fill(0);
  edits.forEach((e, i) => (spend[E + i] = e.price));
  const budget = rows.length;
  add(edits.map((e, i) => [E + i, e.price]), 0, INF);
  for (const [n, d] of question.keep ?? []) {
    const again = relaxes("askAgain", [n, d]), was = c.roster[n][d];
    if (was === null) add([...day(n, d), ...again], -INF, 0);
    else add([[x(n, d, was), 1], ...again.map(([j]) => [j, 1])], 1, INF);
  }
  if (question.take) lower[x(...question.take)] = 1;
  if (question.avoid) upper[x(...question.avoid)] = 0;
  if (lower.some((l, j) => l > upper[j])) return { price: null };

  const starts = [0], indices = [], values = [];
  for (const r of rows) {
    for (const [j, v] of r.terms) indices.push(j), values.push(v);
    starts.push(indices.length);
  }
  const m = highs.createModel({
    numRows: rows.length, numCols: size, colCost: spend, colLower: lower, colUpper: upper, rowLower: rows.map((r) => r.lo), rowUpper: rows.map((r) => r.up),
    integrality: Array(size).fill(highs.constants.variableType.integer), matrix: { format: "csr", numRows: rows.length, numCols: size, starts, indices, values },
  });
  m.options.set({ output_flag: false, mip_rel_gap: 0, mip_abs_gap: 0.999 });
  try {
    m.run();
    if (m.getModelStatus() !== highs.constants.modelStatus.optimal) return { price: null };
    const price = Math.round(m.getObjectiveValue());
    m.changeRowBounds(budget, price, price);
    m.changeColsCost({ kind: "range", from: 0, to: size - 1 }, paid);
    m.run();
    return { price, cost: Math.round(m.getObjectiveValue() + base) };
  } finally {
    m.dispose();
  }
}
