import { readFileSync } from "node:fs";
import { schedule } from "sundial-live";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const day = schedule(d.bookings.map((b) => ({ id: b.id, start: b.start, end: b.end + d.cleaningMinutes, value: b.fee })));
for (const id of d.confirmed) day.lock(id);
const best = day.solve();
const fix = day.repair(d.mustHave);
const [a, b] = d.request.bookings;
const both = day.lock(a).status !== "infeasible" && day.preview(b);
const possible = Boolean(both) && both.status !== "infeasible";
console.log(JSON.stringify({
  before: { bookings: best.ids, fee: best.value },
  after: { released: fix.release, bookings: fix.result.ids, fee: fix.result.value },
  request: { possible, fee: possible ? both.value : null },
}));
