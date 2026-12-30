// Identical inputs in Node and the browser. Ties across recipients are intentional.
function random(seed) {
  return (limit) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  };
}

export function workload(count = 4096, units = 16) {
  const draw = random(20261230);
  return Array.from({ length: count }, (_, id) => ({
    id: String(id),
    gains: Array.from({ length: units }, () => draw(3000)).sort((a, b) => b - a),
  }));
}

export function budgets(capacity, length = 120) {
  const draw = random(341);
  let previous = -1;
  return Array.from({ length }, () => {
    const next = draw(capacity + 1);
    previous = next === previous ? (next + 1) % (capacity + 1) : next;
    return previous;
  });
}
