import { readFileSync } from "node:fs";
import { Desk } from "sundial-roster";

const w = JSON.parse(readFileSync(process.argv[2], "utf8"));
const id = (s) => (s === null ? null : w.shifts.indexOf(s)), who = (name) => w.people.findIndex((p) => p.name === name);
const desk = new Desk({
  days: w.days,
  shifts: w.shifts,
  forbidden: Object.entries(w.notAfter).flatMap(([a, list]) => list.map((b) => [id(a), id(b)])),
  need: w.staffNeeded.map((day) => w.shifts.map((s) => day[s])),
  nurses: w.people.map((p) => ({ maxRun: p.maxDaysInARow, maxShifts: p.maxShifts, worked: 0, run: p.daysInARowBefore, last: id(p.lastShiftBefore) })),
  roster: w.people.map((p) => w.roster[p.name].map(id)),
  absent: w.absent.map((a) => [who(a.name), a.day]),
  price: w.people.map((p) => w.roster[p.name].map((s, d) => (s === null ? p.dayOffChange : p.workdayChange) + (d % 7 >= 5 ? w.weekendExtra : 0))),
});
const show = (a) =>
  a.status === "optimal" ? { cost: a.cost, roster: Object.fromEntries(w.people.map((p, n) => [p.name, a.roster[n].map((s) => (s === null ? null : w.shifts[s]))])) } : null;
console.log(JSON.stringify({
  repair: show(desk.repair()),
  people: Object.fromEntries(w.people.map((p, n) => [p.name, show(desk.involve(n))])),
  request: show(desk.take(who(w.request.name), w.request.day, id(w.request.shift))),
}));
