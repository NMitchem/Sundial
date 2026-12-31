import { assignment, type AssignmentPrice, type AssignmentResult } from "sundial-live";

const code = `import { assignment } from "sundial-live";

// The three connected routes in the opening example.
const tasks = ["Harbor", "Depot", "Market"];
const slots = ["C-001", "C-002", "C-003"];
const bids = [[14, 19, 58], [10, 34, 16], [58, 25, 12]];
const run = assignment({
  tasks, slots,
  cost: (t, s) => bids[tasks.indexOf(t)][slots.indexOf(s)]
});

console.log(run.prices("Harbor")); // All complete-plan prices
const offer = run.preview("Harbor", "C-001");
if (offer.status === "optimal") console.log(offer.pairs);

const trial = run.fork();
trial.lock("Harbor", "C-001");
trial.setCost("Depot", "C-003", null);
console.log(trial.solve(), run.solve()); // Original plan preserved`;

const id = (i: number) => String(i + 1).padStart(3, "0");
const tasks = Array.from({ length: 192 }, (_, i) => ["Harbor", "Depot", "Market"][i] ?? "Run " + id(i));
const slots = Array.from({ length: 256 }, (_, j) => "C-" + id(j));
const bids = tasks.map((_, i) => slots.map((_, j) => {
  if (i < 3 && j < 3) return [[14, 19, 58], [10, 34, 16], [58, 25, 12]][i][j];
  if (i === j) return 14 + i % 12;
  return 40 + (17 * i + 31 * j + i * j) % 47;
}));
const usd = (x: number) => "$" + x.toLocaleString("en-US");
const delta = (x: number) => (x < 0 ? "−" : x > 0 ? "+" : "") + usd(Math.abs(x));

export function dispatch(root: HTMLElement) {
  const initial = assignment({
    tasks, slots, cost: (t, s) => bids[tasks.indexOf(t)][slots.indexOf(s)],
  });
  let plan = initial.fork();
  const history: { plan: typeof plan; task: string; slot: string }[] = [];
  root.innerHTML = `
    <div class="kicker">05 / Courier dispatch</div>
    <h1>Is the lowest bid worth it?</h1>
    <p class="intro">Choose a courier for one route. See what changes across 192 deliveries before you commit.</p>
    <div class="row dispatch-tools">
      <label for="dispatch-route">Route</label>
      <select id="dispatch-route">${tasks.map((t) => `<option>${t}</option>`).join("")}</select>
      <button id="dispatch-undo">Undo</button><button id="dispatch-reset" class="link">Reset</button>
    </div>
    <div class="layout dispatch">
      <section class="field">
        <div class="row"><h2>Change in fleet cost</h2><span class="legend" id="dispatch-count"></span></div>
        <div class="dispatch-plot" aria-hidden="true">
          <div class="legend" id="dispatch-scale"></div>
          <div id="dispatch-chart">
            <svg viewBox="0 0 1024 232" preserveAspectRatio="none"></svg>
            <div id="dispatch-cursor"></div>
          </div>
        </div>
        <label for="dispatch-rank" class="row legend"><span>Lowest bid</span><span>Highest bid</span></label>
        <input id="dispatch-rank" type="range" min="0" value="0" aria-label="Courier by bid, lowest first">
        <div class="row dispatch-offer"><strong id="dispatch-offer"></strong><span id="dispatch-position" class="legend"></span></div>
        <div class="row dispatch-shortcuts">
          <button id="dispatch-low">Lowest bid</button><button id="dispatch-best">Best fleet cost</button>
        </div>
        <p class="fieldfoot">Each bar prices one courier with every other route covered. Drag the slider or use its arrow keys to compare bids.</p>
      </section>
      <section class="panel">
        <div class="row"><h2>Fleet impact</h2><span class="muted" id="dispatch-locks"></span></div>
        <div aria-live="polite">
          <div class="big" id="dispatch-total"></div>
          <div class="muted" id="dispatch-budget"></div>
          <div class="lines">
            <div><span id="dispatch-local"></span><strong id="dispatch-direct"></strong></div>
            <div><span id="dispatch-others"></span><strong id="dispatch-indirect"></strong></div>
          </div>
          <div id="dispatch-moves"></div>
        </div>
        <button class="primary" id="dispatch-pin"></button>
        <button id="dispatch-remove">Remove qualification</button>
        <p class="note" id="dispatch-status" role="status"></p>
      </section>
    </div>
    <p class="fine">Each courier can take one route. A new lock replaces the lock on this route and keeps every other commitment. Removing a qualification rules out just this pairing. Undo restores the previous plan.</p>`;

  const get = (name: string) => root.querySelector<HTMLElement>("#dispatch-" + name)!;
  const route = get("route") as HTMLSelectElement;
  const rank = get("rank") as HTMLInputElement;
  const remove = get("remove") as HTMLButtonElement;
  const undo = get("undo") as HTMLButtonElement;
  const chart = get("chart");
  let prices: AssignmentPrice[] = [];
  const selected = () => prices[Number(rank.value)];
  const bid = (s: string) => bids[route.selectedIndex][slots.indexOf(s)];

  function impact(base: AssignmentResult, next: AssignmentResult, unchanged: string) {
    if (next.status !== "optimal" || base.status !== "optimal") throw Error("Dispatch needs two complete plans");
    const task = route.value, i = route.selectedIndex, extra = next.cost - base.cost;
    const direct = next.pairs[i].cost - base.pairs[i].cost;
    const changes = next.pairs.filter((p, k) => p.slot !== base.pairs[k].slot);
    const others = changes.filter((p) => p.task !== task).length;
    get("total").textContent = delta(extra);
    get("total").classList.toggle("green", extra <= 0);
    get("budget").textContent = usd(base.cost) + " → " + usd(next.cost) + " for all routes";
    get("local").textContent = task + " alone";
    get("direct").textContent = delta(direct);
    get("others").textContent = others + (others === 1 ? " other route" : " other routes") + " changed";
    get("indirect").textContent = delta(extra - direct);
    get("moves").innerHTML = changes.map((p) => {
      const old = base.pairs[tasks.indexOf(p.task)];
      return `<div class="row"><span>${p.task}</span><span>${old.slot} → ${p.slot}</span><strong>${delta(p.cost - old.cost)}</strong></div>`;
    }).join("") || unchanged;
  }

  function preview() {
    const task = route.value, offer = selected(), next = plan.preview(task, offer.slot);
    if (next.status !== "optimal" || next.cost !== offer.cost)
      throw Error("Dispatch preview does not match the quoted price");
    impact(plan.solve(), next, "The current plan already uses this courier.");
    get("status").textContent = "";
    get("offer").innerHTML = `<span>${offer.slot} · ${usd(bid(offer.slot))}</span><small>Fleet ${delta(offer.extraCost)}</small>`;
    get("position").textContent = "Bid " + (Number(rank.value) + 1) + " of " + prices.length;
    get("cursor").style.left = (100 * (Number(rank.value) + 0.5) / prices.length) + "%";
    rank.setAttribute("aria-valuetext", offer.slot + ", bid " + usd(bid(offer.slot)) + ", fleet " + delta(offer.extraCost));
    const fixed = plan.locks().get(task);
    get("pin").textContent = fixed === offer.slot ? "Release " + task : (fixed ? "Switch to " : "Lock ") + offer.slot;
    remove.disabled = fixed === offer.slot;
  }

  function update(slot?: string, message = "") {
    const locks = plan.locks();
    prices = [...plan.prices(route.value)].sort((a, b) => bid(a.slot) - bid(b.slot));
    rank.max = String(prices.length - 1);
    rank.value = String(Math.max(0, prices.findIndex((p) => p.slot === slot)));
    undo.disabled = !history.length;
    get("count").textContent = prices.length + (prices.length === 1 ? " feasible bid" : " feasible bids");
    get("locks").textContent = locks.size + " locked";
    const lo = Math.min(0, ...prices.map((p) => p.extraCost));
    const hi = Math.max(0, ...prices.map((p) => p.extraCost));
    get("scale").innerHTML = `<span>${delta(hi)}</span><span>${delta(lo)}</span>`;
    const scale = 220 / (hi - lo || 1), zero = 6 + hi * scale;
    const width = 1024 / prices.length;
    chart.querySelector("svg")!.innerHTML = prices.map((p, i) => {
      const h = p.extraCost * scale;
      return `<rect x="${i * width}" y="${zero - Math.max(0, h)}" width="${width - 1}" height="${Math.max(2, Math.abs(h))}" fill="${h > 0 ? "#adceca" : "#64e2a7"}"/>`;
    }).join("") + `<path d="M0 ${zero}H1024" stroke="#fff" opacity=".6"/>`;
    preview();
    get("status").textContent = message;
  }

  function commit(drop: boolean) {
    const task = route.value, slot = selected().slot;
    const release = plan.locks().get(task) === slot;
    const branch = plan.fork();
    const result = drop ? branch.setCost(task, slot, null) : release ? branch.unlock(task) : branch.lock(task, slot);
    if (result.status === "infeasible") {
      get("status").textContent = result.reason + " No change made.";
      return;
    }
    const before = plan.solve();
    history.push({ plan, task, slot });
    plan = branch;
    update(result.pairs[route.selectedIndex].slot, drop ? slot + " can no longer take " + task + "." :
      release ? task + " released." : slot + " locked to " + task + ".");
    impact(before, result, "No route changed.");
  }

  function select(index: number) {
    rank.value = String(index);
    preview();
  }
  route.onchange = () => update(plan.locks().get(route.value));
  rank.oninput = preview;
  chart.onclick = (event) => {
    const { left, width } = chart.getBoundingClientRect();
    select(Math.floor(prices.length * (event.clientX - left) / width));
  };
  get("low").onclick = () => select(0);
  get("best").onclick = () => select(prices.reduce((k, p, i) => p.cost < prices[k].cost ? i : k, 0));
  get("pin").onclick = () => commit(false);
  remove.onclick = () => commit(true);
  undo.onclick = () => {
    const saved = history.pop()!;
    plan = saved.plan;
    route.value = saved.task;
    update(saved.slot, "Previous plan restored.");
  };
  get("reset").onclick = () => {
    plan = initial.fork();
    history.length = 0;
    route.selectedIndex = 0;
    update();
  };
  update();
  return { code, dispose: undefined };
}
