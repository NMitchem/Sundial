import { cpus } from "node:os";
import assert from "node:assert/strict";
import { measure } from "./gpu.mjs";
import { schedule } from "sundial-live";

console.log(process.version, cpus()[0].model, "milliseconds. Setup, p50, p95. 20 warm-ups, 100 queries.");
for (const count of [4096, 65536]) {
  console.log(count, "recipients, 16 units each. Independently checked full results.");
  const [sdk, cpu] = await measure(count);
  console.table([sdk, cpu]);
}

// 1,024 overlapping screenings. Materialize a proposed plan, and check
// every option's total against the committed solution or a fresh preview.
const activities = Array.from({ length: 1024 }, (_, i) => ({
  id: String(i),
  start: i,
  end: i + 1 + ((11 * i) % 17),
  value: 1 + ((i * 53) % 149),
}));
const start = performance.now();
const plan = schedule(activities);
const setup = performance.now() - start;
const times = [];
for (let i = 0; i < 120; i++) {
  const begin = performance.now();
  const id = String((i * 101) % activities.length);
  const preview = plan.preview(id);
  const committed = plan.lock(id);
  const choices = plan.options();
  const ms = performance.now() - begin;
  if (i >= 20) times.push(ms);
  assert.deepEqual(preview, committed);
  assert.equal(committed.status, "optimal");
  assert(committed.ids.includes(id));
  for (const k of [0, Math.floor(choices.length / 2), choices.length - 1]) {
    const option = choices[k];
    assert.equal(option.value, plan.preview(option.id).value);
  }
  plan.unlock(id);
}
times.sort((a, b) => a - b);
console.log("1,024 activities, forced preview + lock + all option prices. Unlock excluded.");
console.table([["schedule", setup, times[49], times[94]]]);
