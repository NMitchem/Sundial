import { allocation } from "sundial-live";

const demo = `import { allocation } from "sundial-live";

// Each extra minute improves a shot by fewer points.
const farm = allocation([
  { id: "title", gains: [12, 9, 4] },
  { id: "pan", gains: [14, 6, 5] }
]);

const result = farm.solve(3);
console.log(result.amounts); // [2, 1]
console.log(farm.explain(3).next); // "pan"
console.log(farm.impact(3, 4).deltaValue); // 6`;

// A deterministic synthetic workload. Adjacent frames share shot complexity.
const cols = 96,
  rows = 48,
  max = 16;
const jobs = Array.from({ length: cols * rows }, (_, i) => {
  const x = (i % cols) / cols,
    y = Math.floor(i / cols) / rows;
  const wave =
    Math.sin(10 * x + 4 * y + 2 * Math.cos(7 * y - 3 * x)) +
    0.64 * Math.sin(15 * y - 8 * x + Math.sin(10 * x)) +
    0.38 * Math.cos(19 * x + 14 * y);
  const intensity = 1700 + 570 * wave + 160 * Math.sin(147 * i);
  return {
    id: "Frame " + (i + 1),
    gains: Array.from({ length: max }, (_, j) => Math.round(intensity * (1 - j / 22))),
  };
});
const colors = [
  "#272434",
  "#393047",
  "#4c375b",
  "#634276",
  "#785292",
  "#99599b",
  "#b6598a",
  "#d45b76",
  "#ea6156",
  "#f87243",
  "#fc8b3b",
  "#ffa94b",
  "#ffc262",
  "#ffd780",
  "#ffe59f",
  "#fff0c4",
  "#fff8e2",
];
const format = (n: number) => n.toLocaleString("en-US");
export function farm(root: HTMLElement) {
  const plan = allocation(jobs);
  const initial = jobs.length * 7;
  root.innerHTML = `
    <div class="kicker">01 / Allocation</div>
    <h1>Render more with the same budget.</h1>
    <p class="intro">Share a fixed pool of GPU minutes across 4,608 frames. Every extra minute buys a little less detail.</p>
    <div class="layout">
      <section class="field">
        <div class="row"><h2>Minutes per frame</h2><span id="speed"></span></div>
        <canvas aria-label="Allocation heatmap of 4,608 frames" width="1152" height="576"></canvas>
        <div class="row legend"><span>0 min</span><div></div><span>16 min</span></div>
        <div class="row fieldfoot"><span id="detail">Each square is one frame</span><span>96 × 48</span></div>
      </section>
      <section class="panel">
        <div class="row"><label for="budget">GPU budget</label><button class="link" id="reset">Reset</button></div>
        <div class="big" id="amount"></div>
        <input id="budget" type="range" min="0" max="${plan.range.max}" step="1" value="${initial}">
        <div class="row muted"><span>0</span><span>${format(plan.range.max)} min</span></div>
        <div class="lines" aria-live="polite">
          <div><span>Detail score</span><strong id="score"></strong></div>
          <div><span>vs. even split</span><strong class="green" id="gain"></strong></div>
          <div><span>Next minute</span><strong id="next"></strong></div>
        </div>
        <p class="note" id="explain"></p>
      </section>
    </div>
    <p class="fine">The score sums the detail gained by all frames. The even split gives leftover minutes to earlier frames. Timing covers the checked allocation, excluding drawing.</p>`;
  const get = (key: string) => root.querySelector<HTMLElement>("#" + key)!;
  const slider = root.querySelector<HTMLInputElement>("input")!;
  const canvas = root.querySelector("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const legend = root.querySelector<HTMLElement>(".legend div")!;
  legend.style.background = "linear-gradient(to right," + colors.join(",") + ")";
  let previous: readonly number[] = [];
  let focus = -1;
  function detail() {
    get("detail").textContent =
      focus < 0 ? "Each square is one frame" : jobs[focus].id + " · " + previous[focus] + " min assigned";
  }
  canvas.onpointermove = (e) => {
    const bounds = canvas.getBoundingClientRect();
    const x = Math.floor((cols * (e.clientX - bounds.left)) / bounds.width);
    const y = Math.floor((rows * (e.clientY - bounds.top)) / bounds.height);
    focus = x >= 0 && x < cols && y >= 0 && y < rows ? y * cols + x : -1;
    detail();
  };
  canvas.onpointerleave = () => {
    focus = -1;
    detail();
  };
  // Prefix sums give the score of every even split, including leftovers.
  const equal = [0];
  for (let unit = 0; unit < max; unit++)
    for (const job of jobs) equal.push(equal.at(-1)! + job.gains[unit]);
  function update() {
    const b = slider.valueAsNumber;
    const t = performance.now();
    const result = plan.solve(b);
    const ms = performance.now() - t;
    result.amounts.forEach((a, i) => {
      if (previous[i] === a) return;
      ctx.fillStyle = colors[a];
      ctx.fillRect((i % cols) * 12, Math.floor(i / cols) * 12, 10.5, 10.5);
    });
    previous = result.amounts;
    detail();
    slider.setAttribute("aria-valuetext", format(b) + " GPU minutes");
    get("amount").innerHTML = format(b) + " <small>min</small>";
    get("speed").textContent = (ms < 0.1 ? "<0.1" : ms.toFixed(1)) + " ms · Verified";
    get("score").textContent = format(result.value);
    get("gain").textContent = equal[b] ? "+" + ((result.value / equal[b] - 1) * 100).toFixed(1) + "%" : "—";
    const next = plan.explain(b).next;
    get("next").textContent = next ?? "At capacity";
    get("explain").textContent = next
      ? "One more minute on " +
        next.toLowerCase() +
        " would add " +
        format(result.marginal!) +
        " points, the best gain still available."
      : "All frames have reached their 16-minute limit.";
  }
  let pending = 0;
  slider.oninput = () => {
    if (!pending)
      pending = requestAnimationFrame(() => {
        pending = 0;
        update();
      });
  };
  get("reset").onclick = () => {
    slider.value = String(initial);
    update();
  };
  update();
  return {
    code: demo,
    dispose() {
      cancelAnimationFrame(pending);
    },
  };
}
