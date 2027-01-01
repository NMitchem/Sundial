// How far would prices have to move before a preferred choice is the best one?
//
// Move prices in a straight line and every plan's price moves in one too. The
// cheapest price over all plans then bends only downwards, so between two solved
// steps it can't fall below the line joining them. A few solves settle the range.
// Every step from 0 is settled, because a choice can win, lose and win again.
import { bends, reprice } from "./check.mjs";
import { Desk } from "./desk.mjs";

/**
 * `question` is `{ take, keep? }`. `change` is `{ days: [[nurse, day], …], step: 1 | -1, most }`:
 * those days get dearer or cheaper together, one unit a step, for at most `most`
 * steps, and never below 0. `best` is the first step at which some cheapest repair
 * makes the choice, and `needed` the first at which every cheapest repair does.
 * Either can be null. checkPrefer confirms both from `points`, without a solver.
 */
export function prefer(c, question, change) {
  const { take, keep } = question, sides = [{ keep, take }, { keep, avoid: take }], corners = bends(c, change);
  const desk = new Desk(c), points = new Map(), grids = new Map(), away = new Set(c.absent.map(String));
  const grid = (k) => grids.get(k) ?? grids.set(k, reprice(c, change, k).price).get(k);
  const changed = (roster) => roster.flatMap((r, n) => r.flatMap((s, d) => (s !== c.roster[n][d] && !away.has(`${n},${d}`) ? [[n, d]] : [])));
  const cost = (cells, k) => cells.reduce((t, [n, d]) => t + grid(k)[n][d], 0);
  const solve = (k) => {
    if (points.has(k)) return;
    desk.reprice(grid(k));
    const answers = sides.map((q) => desk.answer(q));
    points.set(k, { k, answers, cells: answers.map((a) => changed(a.roster)) });
  };
  const around = (k) => {
    const solved = [...points.keys()];
    return [Math.max(...solved.filter((j) => j <= k)), Math.min(...solved.filter((j) => j >= k))].map((j) => points.get(j));
  };
  // The least and most each side can cost at step k, from the solved steps around it.
  const range = (k) => {
    const [a, b] = around(k), width = b.k - a.k;
    return [0, 1].map((i) => [
      width ? Math.ceil((a.answers[i].cost * (b.k - k) + b.answers[i].cost * (k - a.k)) / width) : a.answers[i].cost,
      Math.min(cost(a.cells[i], k), cost(b.cells[i], k)),
    ]);
  };
  const done = (best, needed) => ({
    status: "priced", best, needed, solved: points.size,
    points: [...points.values()].sort((a, b) => a.k - b.k).map(({ k, answers }) => ({ k, answers: answers.map(({ roster, proof }) => ({ roster, proof })) })),
  });
  try {
    // Prices can't make an impossible choice possible, or give a forced one a rival.
    const mine = desk.answer(sides[0]);
    if (mine.status !== "optimal") return { status: "impossible", how: mine.how, proof: mine.proof ?? { unit: 1, rules: [] } };
    const rival = desk.answer(sides[1]);
    if (rival.status !== "optimal") return { status: "priced", best: 0, needed: 0, solved: 1, plan: mine.roster, never: rival.proof };
    solve(0);
    let best = null;
    for (let k = 0; k <= change.most; k++) {
      solve(corners.find((e) => e >= k));
      for (;;) {
        const [[low, high], [otherLow, otherHigh]] = range(k);
        if (best === null && high <= otherLow) best = k;
        if (best !== null && high < otherLow) return done(best, k);
        if (best === null ? low > otherHigh : low >= otherHigh) break;
        // Solve where the bounds are furthest apart. That's where one plan takes over from another.
        const [a, b] = around(k);
        if (a === b) throw new Error("Unresolved: the solver's prices disagree with its plans");
        let widest = k, gap = -1;
        for (let j = a.k + 1; j < b.k; j++) {
          const g = range(j).reduce((t, [l, h]) => t + h - l, 0);
          if (g > gap) (gap = g), (widest = j);
        }
        solve(widest);
      }
    }
    return done(best, null);
  } finally {
    desk.dispose();
  }
}
