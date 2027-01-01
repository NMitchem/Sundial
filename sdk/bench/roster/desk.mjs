// Questions about one disrupted roster, answered by one HiGHS model kept alive.
// A thin layer on purpose: HiGHS does the search, check.mjs judges the answers.
//
// Price of a repair: 1 for changing a shift, 2 for working a day off, 1 more at
// a weekend, unless the case brings its own prices. Days before `from`, or
// before the first absence, are past. All the rules are hard.
import loadHighs from "highs";

const highs = await loadHighs();
const { modelStatus, variableType } = highs.constants;
const FREE = highs.infinity, UNITS = [1, 2, 3, 4, 5, 6, 8, 12, 24, 60, 840, 2 ** 20];

// Refuse a malformed case instead of answering a different question.
function validate(c) {
  const bad = (what) => { throw new TypeError(`Invalid case: ${what}`); };
  const int = (v, lo, hi = Infinity) => Number.isSafeInteger(v) && v >= lo && v < hi;
  const grid = (g, rows, cols, ok) => Array.isArray(g) && g.length === rows && g.every((r) => Array.isArray(r) && r.length === cols && r.every(ok));
  const kinds = c.shifts?.length, staff = c.nurses?.length, shift = (s) => s === null || int(s, 0, kinds);
  if (!int(c.days, 1) || !int(kinds, 1) || !int(staff, 1)) bad("days, shifts and nurses");
  if (!Array.isArray(c.forbidden) || !c.forbidden.every((p) => p.length === 2 && p.every((s) => int(s, 0, kinds)))) bad("forbidden");
  if (!grid(c.need, c.days, kinds, (k) => int(k, 0))) bad("need");
  if (!grid(c.roster, staff, c.days, shift)) bad("roster");
  if (c.price && !grid(c.price, staff, c.days, (p) => int(p, 0, 1e6))) bad("price");
  if (!c.nurses.every((n) => [n.maxShifts, n.maxRun, n.worked, n.run].every((v) => int(v, 0)) && shift(n.last) && (n.run > 0) === (n.last !== null))) bad("nurses");
  if (c.from !== undefined && !int(c.from, 0, c.days)) bad("from");
  if (!Array.isArray(c.absent) || (!c.absent.length && c.from === undefined) || !c.absent.every(([n, d]) => int(n, 0, staff) && int(d, c.from ?? 0, c.days))) bad("absent");
}

const whole = (x) => x.every((v) => Math.abs(v - Math.round(v)) < 1e-6);

export class Desk {
  #c; #start; #cell = new Map(); #cells = []; #cost = []; #rows = []; #base = 0; #askRow; #lp; #ip; #home; #best; #pins; #gaps;

  /** `pin: false` sends every fractional answer straight to the integer program. */
  constructor(c, { pin = true } = {}) {
    validate(c);
    this.#c = c;
    this.#pins = pin;
    this.#start = c.from ?? Math.min(...c.absent.map(([, d]) => d));
    const away = new Set(c.absent.map(String));
    for (let n = 0; n < c.nurses.length; n++)
      for (let d = this.#start; d < c.days; d++) {
        if (away.has(String([n, d]))) continue;
        for (let s = 0; s < c.shifts.length; s++) {
          this.#cell.set(`${n},${d},${s}`, this.#cells.length);
          this.#cells.push([n, d, s]);
        }
      }
    this.#charge();
    this.#write();
    this.#lp = this.#model(false);
  }

  // Leaving a day alone is free, so a worked one is charged up front and refunded.
  #charge() {
    const { roster, price } = this.#c;
    this.#base = 0;
    this.#cost = this.#cells.map(([n, d, s]) => {
      const was = roster[n][d], p = price?.[n][d] ?? (was === null ? 2 : 1) + (d % 7 > 4 ? 1 : 0);
      if (was === s) this.#base += p;
      return was === null ? p : was === s ? -p : 0;
    });
  }

  /** Ask the next questions at other prices, on the same model. */
  reprice(price) {
    validate((this.#c = { ...this.#c, price }));
    this.#charge();
    this.#best = undefined;
    for (const m of [this.#lp, this.#ip]) m?.changeColsCost({ kind: "range", from: 0, to: this.#cells.length - 1 }, this.#cost);
  }

  #at(n, days, shifts) {
    return days.flatMap((d) => shifts.map((s) => this.#cell.get(`${n},${d},${s}`))).filter((j) => j !== undefined);
  }

  #write() {
    const c = this.#c, all = c.shifts.map((_, s) => s), start = this.#start;
    const open = Array.from({ length: c.days - start }, (_, i) => start + i);
    // A rule about nobody only matters when it can't be met, such as a shift with no one left to work it.
    const row = (name, cols, lo, up, values) => (cols.length || lo > 0 || up < 0) && this.#rows.push({ name, cols, lo, up, values });
    // One row per set of followers: any shift that forbids all of them, then any of them.
    const followers = new Map();
    for (const a of all) {
      const after = c.forbidden.filter(([x]) => x === a).map(([, y]) => y).sort();
      if (after.length) followers.set(String(after), after);
    }
    const pairs = [...followers.values()].map((B) => [all.filter((a) => B.every((b) => c.forbidden.some(([x, y]) => x === a && y === b))), B]);
    c.nurses.forEach((nurse, n) => {
      const past = (d) => (d >= 0 ? c.roster[n][d] !== null : -d <= nurse.run);
      for (const d of open) {
        row(["one", n, d], this.#at(n, [d], all), -FREE, 1);
        for (const [A, B] of pairs) {
          const before = d > 0 ? c.roster[n][d - 1] : nurse.last;
          if (d > start) row(["after", n, d, A, B], [...this.#at(n, [d - 1], A), ...this.#at(n, [d], B)], -FREE, 1);
          else if (A.includes(before)) row(["after", n, d, A, B], this.#at(n, [d], B), -FREE, 0);
        }
        const window = Array.from({ length: nurse.maxRun + 1 }, (_, i) => d - i), free = window.filter((e) => e >= start);
        const room = nurse.maxRun - window.filter((e) => e < start && past(e)).length;
        if (free.length > room) row(["run", n, d], this.#at(n, free, all), -FREE, room);
      }
      const room = nurse.maxShifts - nurse.worked - c.roster[n].slice(0, start).filter((s) => s !== null).length;
      if (room < open.length) row(["cap", n], this.#at(n, open, all), -FREE, room);
    });
    for (const d of open) for (const s of all) row(["need", d, s], c.nurses.flatMap((_, n) => this.#at(n, [d], [s])), c.need[d][s], FREE);
    this.#askRow = this.#rows.length; // one dormant row per nurse: at least one of their days changes
    c.nurses.forEach((_, n) => {
      const cols = [], values = [];
      let duties = 0;
      for (const j of this.#at(n, open, all)) {
        const [, d, s] = this.#cells[j], was = c.roster[n][d];
        if (was === s) duties++;
        if (was === null || was === s) cols.push(j), values.push(was === s ? -1 : 1);
      }
      this.#rows.push({ name: ["ask", n], cols, lo: -FREE, up: FREE, values, asked: 1 - duties });
    });
  }

  #model(whole) {
    const starts = [0], indices = [], values = [], rows = this.#rows, size = this.#cells.length;
    for (const r of rows) {
      r.cols.forEach((j, i) => (indices.push(j), values.push(r.values ? r.values[i] : 1)));
      starts.push(indices.length);
    }
    const m = highs.createModel({
      numRows: rows.length, numCols: size, colCost: this.#cost, colLower: Array(size).fill(0), colUpper: Array(size).fill(1),
      rowLower: rows.map((r) => r.lo), rowUpper: rows.map((r) => r.up),
      ...(whole && { integrality: Array(size).fill(variableType.integer) }),
      matrix: { format: "csr", numRows: rows.length, numCols: size, starts, indices, values },
    });
    m.options.set(whole ? { output_flag: false, mip_rel_gap: 0, mip_abs_gap: 0.999 } : { output_flag: false, presolve: "off", solver: "simplex" });
    return m;
  }

  // Refused changes stay as published until the question is over.
  #hold(m, keep = [], on) {
    for (const [n, d] of keep) {
      if (d < this.#start) continue;
      const was = this.#c.roster[n][d];
      this.#c.shifts.forEach((_, s) => m.changeColBounds(this.#cell.get(`${n},${d},${s}`), on && was === s ? 1 : 0, on && was !== s ? 0 : 1));
    }
  }

  // Apply one question to a model, or put the model back.
  #pose(m, q, on) {
    if (q.involve !== undefined) {
      const i = this.#askRow + q.involve;
      m.changeRowBounds(i, on ? this.#rows[i].asked : -FREE, FREE);
    }
    if (q.take) m.changeColBounds(this.#cell.get(String(q.take)), on ? 1 : 0, 1);
    if (q.avoid) m.changeColBounds(this.#cell.get(String(q.avoid)), 0, on ? 0 : 1);
  }

  #run(m) {
    m.run();
    const s = m.getModelStatus();
    if (s === modelStatus.infeasible || s === modelStatus.unboundedOrInfeasible) return null;
    if (s !== modelStatus.optimal) throw new Error(`Unresolved: HiGHS status ${s}`);
    return m.getSolution();
  }

  #proof(duals) {
    const used = [];
    this.#rows.forEach((r, i) => r.name[0] !== "one" && Math.abs(duals[i]) > 1e-9 && used.push([r.name, duals[i]]));
    const unit = UNITS.find((u) => used.every(([, y]) => Math.abs(y * u - Math.round(y * u)) < 1e-6)) ?? UNITS.at(-1);
    return { unit, rules: used.map(([name, y]) => [name, Math.round(y * unit)]).filter(([, y]) => y) };
  }

  #roster(x) {
    const plan = this.#c.roster.map((r) => r.map((s, d) => (d < this.#start ? s : null)));
    x.forEach((v, j) => {
      if (v > 0.5) plan[this.#cells[j][0]][this.#cells[j][1]] = this.#cells[j][2];
    });
    return plan;
  }

  #answer(q) {
    const lp = this.#lp;
    if (q.take && q.take[1] < this.#start) {
      const [n, d, s] = q.take;
      return this.#c.roster[n][d] === s ? this.repair() : { status: "impossible", how: "past" };
    }
    if (q.take && !this.#cell.has(String(q.take))) return { status: "impossible", how: "absent" };
    if (q.avoid && (q.take || q.involve !== undefined || !this.#cell.has(String(q.avoid)))) throw new TypeError("Invalid question: avoid");
    for (const [n, d] of q.keep ?? []) {
      if (!(this.#c.roster[n]?.[d] !== undefined) || (d >= this.#start && !this.#cell.has(`${n},${d},0`))) throw new TypeError(`Invalid question: keep ${n},${d}`);
      if (q.take?.[0] === n && q.take[1] === d && q.take[2] !== this.#c.roster[n][d]) return { status: "impossible", how: "linear", proof: { unit: 1, rules: [] } };
      if (q.avoid?.[0] === n && q.avoid[1] === d && q.avoid[2] === this.#c.roster[n][d]) return { status: "impossible", how: "linear", proof: { unit: 1, rules: [] } };
    }
    this.#hold(lp, q.keep, true);
    const a = this.#search(q);
    this.#hold(lp, q.keep, false);
    return a;
  }

  #search(q) {
    const lp = this.#lp;
    if (this.#home) lp.setBasis(this.#home);
    this.#pose(lp, q, true);
    const s = this.#run(lp);
    if (!s) return this.#impossible(q);
    const bound = Math.ceil(lp.getObjectiveValue() + this.#base - 1e-6) || 0, proof = this.#proof(s.rowDual);
    if (!this.#home) this.#home = lp.getBasis();
    const found = whole(s.colValue) ? s.colValue : this.#pins ? this.#pin(s.colValue, bound) : null;
    this.#pose(lp, q, false);
    if (found) return { status: "optimal", how: found === s.colValue ? "linear" : "pinned", cost: bound, roster: this.#roster(found), proof };
    this.#ip ??= this.#model(true);
    this.#hold(this.#ip, q.keep, true);
    this.#pose(this.#ip, q, true);
    const w = this.#run(this.#ip), cost = w && Math.round(this.#ip.getObjectiveValue() + this.#base);
    this.#pose(this.#ip, q, false);
    this.#hold(this.#ip, q.keep, false);
    if (!w) return { status: "impossible", how: "search" };
    // The linear bound still proves the cost when no whole number fits between them.
    return { status: "optimal", how: bound === cost ? "search, proved" : "search", cost, roster: this.#roster(w.colValue), proof };
  }

  // Fractions often mean several plans tie. Pin the likeliest shift and solve
  // again until one is left. If a pin costs more, rule that shift out instead.
  #pin(x, bound) {
    const lp = this.#lp, pinned = [];
    const tied = () => {
      const s = this.#run(lp);
      return s && lp.getObjectiveValue() + this.#base <= bound + 1e-6 ? s.colValue : null;
    };
    let found = null;
    while (pinned.length < 30) {
      let pick = -1;
      x.forEach((v, j) => v < 1 - 1e-6 && v > 1e-6 && (pick < 0 || v > x[pick] + 1e-9) && (pick = j));
      if (pick < 0) { found = x; break; }
      lp.changeColBounds(pick, 1, 1);
      pinned.push(pick);
      let next = tied();
      if (!next) lp.changeColBounds(pick, 0, 0), (next = tied());
      if (!next) break;
      x = next;
    }
    for (const j of pinned) lp.changeColBounds(j, 0, 1);
    return found;
  }

  // How close can the rules get to granting the request? Falling short is the proof.
  #impossible(q) {
    const lp = this.#lp;
    this.#pose(lp, q, false);
    const conflict = this.#contradiction(q);
    if (conflict) return { status: "impossible", how: "linear", proof: conflict };
    if (q.involve === undefined && !q.take) return { status: "impossible", how: "search" };
    const cost = Array(this.#cells.length).fill(0), ask = q.involve !== undefined && this.#rows[this.#askRow + q.involve];
    if (ask) ask.cols.forEach((j, i) => (cost[j] = -ask.values[i]));
    else cost[this.#cell.get(String(q.take))] = -1;
    const all = { kind: "range", from: 0, to: this.#cells.length - 1 };
    lp.changeColsCost(all, cost);
    const s = this.#run(lp), short = s && lp.getObjectiveValue() > -(ask ? ask.asked : 1) + 1e-6, proof = s && this.#proof(s.rowDual);
    lp.changeColsCost(all, this.#cost);
    return short ? { status: "impossible", how: "linear", proof } : { status: "impossible", how: "search" };
  }

  // Let shifts go short and count the gaps. If the count can't reach zero, the
  // rules contradict each other, and the prices of the gaps say which ones.
  #contradiction({ keep, avoid }) {
    if (!this.#gaps) {
      const m = (this.#gaps = this.#model(false));
      m.changeColsCost({ kind: "range", from: 0, to: this.#cells.length - 1 }, Array(this.#cells.length).fill(0));
      this.#rows.forEach((r, i) => r.name[0] === "need" && r.lo > 0 && m.addCol(1, 0, FREE, { indices: [i], values: [1] }));
    }
    this.#hold(this.#gaps, keep, true);
    this.#pose(this.#gaps, { avoid }, true);
    const s = this.#run(this.#gaps), proof = s && this.#gaps.getObjectiveValue() > 1e-6 ? this.#proof(s.rowDual) : null;
    this.#pose(this.#gaps, { avoid }, false);
    this.#hold(this.#gaps, keep, false);
    return proof;
  }

  /** One question on its own, without solving for the cheapest repair first. */
  answer(question) {
    return this.#answer(question);
  }

  /** The cheapest repair. */
  repair() {
    return (this.#best ??= this.#answer({}));
  }

  /** The cheapest repair that changes one of this nurse's days. */
  involve(n) {
    this.repair();
    return this.#answer({ involve: n });
  }

  /** The cheapest repair in which this nurse works shift s on day d. */
  take(n, d, s) {
    this.repair();
    return this.#answer({ take: [n, d, s] });
  }

  /** The cheapest repair that leaves these [nurse, day] pairs as published. */
  refuse(keep) {
    this.repair();
    return this.#answer({ keep });
  }

  get size() {
    return { columns: this.#cells.length, rows: this.#rows.length };
  }

  dispose() {
    this.#lp.dispose();
    this.#ip?.dispose();
    this.#gaps?.dispose();
  }
}
