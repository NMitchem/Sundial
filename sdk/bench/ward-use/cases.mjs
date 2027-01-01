// Synthetic wards, their answers and the grader. Nothing here is real data.
//   node cases.mjs make FILE [SEED]       write the case an agent sees
//   node cases.mjs grade SCRIPT [SEED]    run SCRIPT on that case and the held-out ones
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { checkPlan, checkProof } from "../roster/check.mjs";
import { Desk } from "../roster/desk.mjs";

export const HELD_OUT = 10, LIMIT_MS = 20_000, SEED = 20270101;
const SHIFTS = ["Early", "Late", "Night"], NOT_AFTER = { Early: [], Late: ["Early"], Night: ["Early", "Late"] };
const FIRST = "Ada Ben Cleo Dev Eli Fay Gus Hana Ivo Jun".split(" "), LAST = ["Reed", "Shaw", "Vale"];

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
}

// Fill the ward a day at a time, giving shifts to whoever has worked least.
function publish(pick, size, days) {
  const staffing = [Math.round(size * 0.27), Math.round(size * 0.2), Math.round(size * 0.14)].map((k) => Math.max(1, k));
  const people = Array.from({ length: size }, (_, i) => {
    const daysInARowBefore = pick(3) ? 0 : 1 + pick(3);
    return {
      name: `${FIRST[i % 10]} ${LAST[Math.floor(i / 10)]}`, maxDaysInARow: 4 + pick(2), maxShifts: 0, daysInARowBefore,
      lastShiftBefore: daysInARowBefore ? SHIFTS[pick(3)] : null, workdayChange: 1 + pick(3), dayOffChange: 3 + pick(4),
    };
  });
  const roster = people.map(() => []), run = people.map((p) => p.daysInARowBefore), last = people.map((p) => p.lastShiftBefore), count = people.map(() => 0);
  const staffNeeded = [];
  for (let d = 0; d < days; d++) {
    const today = staffing.map((k) => Math.max(1, k - (d % 7 > 4 ? 1 : 0)));
    staffNeeded.push(Object.fromEntries(SHIFTS.map((s, i) => [s, today[i]])));
    const due = Array(size).fill(null);
    for (const s of [2, 1, 0]) {
      const open = people.map((_, n) => n).filter((n) => due[n] === null && run[n] < people[n].maxDaysInARow && !(last[n] && NOT_AFTER[last[n]].includes(SHIFTS[s])));
      // Someone mid-run tends to keep working, as on a real ward.
      const keen = new Map(open.map((n) => [n, count[n] - (run[n] && run[n] < 4 ? 2.5 : 0) + pick(100) / 60]));
      const chosen = open.sort((a, b) => keen.get(a) - keen.get(b)).slice(0, today[s] + (pick(9) ? 0 : 1));
      if (chosen.length < today[s]) return null;
      for (const n of chosen) due[n] = SHIFTS[s];
    }
    due.forEach((s, n) => {
      roster[n].push(s);
      last[n] = s;
      run[n] = s ? run[n] + 1 : 0;
      if (s) count[n]++;
    });
  }
  people.forEach((p, n) => (p.maxShifts = count[n] + pick(3)));
  return { days, shifts: SHIFTS, notAfter: NOT_AFTER, staffNeeded, weekendExtra: 1 + pick(3), people, roster: Object.fromEntries(people.map((p, n) => [p.name, roster[n]])) };
}

function draw(pick, size, days, early) {
  for (;;) {
    const ward = publish(pick, size, days);
    if (!ward) continue;
    // An early absence makes the days worked before the roster count.
    const start = early ? pick(2) : 5 + pick(days - 12), absent = [];
    for (let i = 0; i <= pick(2); i++) {
      const name = ward.people[pick(size)].name, length = 2 + pick(4);
      for (let d = start + (i ? pick(3) : 0), k = 0; k < length && d < days; k++, d++) if (!absent.some((a) => a.name === name && a.day === d)) absent.push({ name, day: d });
    }
    if (!absent.some((a) => a.day === start)) continue;
    const day = start + pick(Math.min(6, days - start));
    return { ...ward, absent, request: { name: ward.people[pick(size)].name, day, shift: SHIFTS[pick(3)] } };
  }
}

// The same case in the numbered form the checker reads.
export function numbered(w) {
  const at = new Map(w.people.map((p, n) => [p.name, n])), s = (x) => (x === null ? null : w.shifts.indexOf(x));
  return {
    days: w.days, shifts: w.shifts, forbidden: w.shifts.flatMap((a, i) => w.notAfter[a].map((b) => [i, s(b)])),
    need: w.staffNeeded.map((r) => w.shifts.map((x) => r[x])),
    nurses: w.people.map((p) => ({ maxShifts: p.maxShifts, maxRun: p.maxDaysInARow, worked: 0, run: p.daysInARowBefore, last: s(p.lastShiftBefore) })),
    roster: w.people.map((p) => w.roster[p.name].map(s)), absent: w.absent.map((a) => [at.get(a.name), a.day]),
    price: w.people.map((p) => w.roster[p.name].map((x, d) => (x === null ? p.dayOffChange : p.workdayChange) + (d % 7 > 4 ? w.weekendExtra : 0))),
  };
}

const questions = (w) => [{}, ...w.people.map((_, n) => ({ involve: n })), { take: [w.people.findIndex((p) => p.name === w.request.name), w.request.day, w.shifts.indexOf(w.request.shift)] }];

function solve(w) {
  const c = numbered(w), desk = new Desk(c), key = questions(w).map((q) => {
    const a = desk.answer(q);
    if (a.status === "optimal" && checkPlan(c, a.roster, q) !== a.cost) throw new Error("Bad key");
    return { cost: a.status === "optimal" ? a.cost : null, proved: a.status === "optimal" ? checkProof(c, q, a.proof) === a.cost : a.how !== "search" && (!a.proof || checkProof(c, q, a.proof, true)) };
  });
  desk.dispose();
  return key;
}

/** The shown case asks for something impossible. Held-out cases vary in size. */
export function wards(seed = SEED) {
  const pick = random(seed), out = [];
  while (out.length <= HELD_OUT) {
    const shown = !out.length, ward = draw(pick, shown ? 12 : [10, 14, 18, 24, 30][out.length % 5], shown || out.length % 2 ? 28 : 21, out.length % 3 === 1), key = solve(ward);
    if (key[0].cost === null || (shown && (key.at(-1).cost !== null || key.slice(1, -1).every((k) => k.cost === key[0].cost)))) continue;
    out.push({ ward, key });
  }
  return out;
}

// Right when every price is the lowest and every roster follows the rules.
function judge({ ward, key }, out) {
  const c = numbered(ward), wrong = { repair: 0, people: 0, request: 0 }, notes = new Set();
  const names = ward.people.map((p) => p.name);
  questions(ward).forEach((q, i) => {
    const part = !i ? "repair" : q.take ? "request" : "people", a = part === "people" ? out?.people?.[names[i - 1]] : out?.[part];
    try {
      if (a === undefined) throw new Error("missing");
      if ((a === null) !== (key[i].cost === null)) throw new Error(a ? "claimed an impossible roster" : "missed a possible roster");
      if (a === null) return;
      if (Object.keys(a.roster).length !== names.length) throw new Error("people");
      const plan = names.map((n) => a.roster[n].map((s) => (s === null ? null : ward.shifts.indexOf(s))));
      const paid = checkPlan(c, plan, q);
      if (paid !== a.cost) throw new Error("price doesn't match the roster");
      if (paid !== key[i].cost) throw new Error(paid > key[i].cost ? "not the cheapest" : "cheaper than the key");
    } catch (e) {
      wrong[part]++;
      notes.add(e.message.replace(/\d+,\d+|\d+/g, "#"));
    }
  });
  return { ok: !wrong.repair && !wrong.people && !wrong.request, wrong, notes: [...notes].slice(0, 6) };
}

export function grade(script, seed = SEED) {
  const folder = mkdtempSync(join(tmpdir(), "ward-")), file = join(folder, "case.json");
  try {
    const rows = wards(seed).map((w) => {
      writeFileSync(file, JSON.stringify(w.ward));
      const t = performance.now(), p = spawnSync("node", [resolve(script), file], { cwd: dirname(resolve(script)), encoding: "utf8", timeout: LIMIT_MS, maxBuffer: 1 << 28 });
      const ms = Math.round(performance.now() - t);
      let out = null;
      try { out = JSON.parse(p.stdout); } catch {}
      return { people: w.ward.people.length, days: w.ward.days, ms, late: Boolean(p.error), ...judge(w, out) };
    });
    return { shownCorrect: rows[0].ok, heldOutCorrect: rows.slice(1).filter((r) => r.ok).length, heldOut: HELD_OUT, slowestMs: Math.max(...rows.map((r) => r.ms)), rows };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.filename === process.argv[1]) {
  const [, , command, path, seed = SEED] = process.argv;
  if (command === "make") writeFileSync(path, JSON.stringify(wards(Number(seed))[0].ward, null, 1) + "\n");
  else if (command === "grade") console.log(JSON.stringify(grade(path, Number(seed))));
  else throw new Error("Usage: node cases.mjs make FILE [SEED] | grade SCRIPT [SEED]");
}
