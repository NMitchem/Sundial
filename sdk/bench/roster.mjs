// One wave of simultaneous posts. Only spare staffing and eligibility
// thresholds vary. All scenarios draw the same underlying worker/post pairs.
export const scenarios = [
  { name: "Tight", reserves: 2, rate: 0.03 },
  { name: "Balanced", reserves: 6, rate: 0.07 },
  { name: "Flexible", reserves: 18, rate: 0.13 },
];

export function roster({ reserves, rate }) {
  const n = 72;
  const tasks = Array.from({ length: n }, (_, i) => String(i));
  const slots = Array.from({ length: n + reserves }, (_, i) => String(i));
  const closed = [0, 12, 24, 36, 48, 60];
  const costs = tasks.map((_, i) => {
    // One seeded stream per post keeps the first columns fixed as we add workers.
    let seed = (0x51f715 + Math.imul(0x9e3779b1, i)) >>> 0;
    const draw = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const base = 10000 + 50 * (i % 13); // illustrative cents per post
    return slots.map((_, j) => {
      if (j === i) return base;
      const eligible = draw() < rate;
      const premium = 300 + Math.floor(2500 * draw());
      return eligible ? base + premium : null;
    });
  });
  return { tasks, slots, costs, closed, cost: (task, slot) => costs[Number(task)][Number(slot)] };
}
