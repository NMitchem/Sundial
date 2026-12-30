import { assignment } from "sundial-live";

const code = `import { assignment } from "sundial-live";

const crew = assignment({
  tasks: ["camera", "sound", "lights"],
  slots: ["Kai", "Remy", "Alex"],
  cost: (job, person) => {
    if (job === "camera") return 450;
    return person === "Alex" ? null : 300;
  }
});

// Kai and Remy must cover sound and lights.
console.log(crew.options("camera").map(x => x.slot)); // ["Alex"]
console.log(crew.preview("camera", "Kai")); // conflict`;
const roles = ["Director", "Camera", "Lighting", "Sound", "Editing", "Styling"];
const people = [
  "Alex Chen",
  "Bea West",
  "Cal Vega",
  "Dev Park",
  "Emi Reed",
  "Fran Silva",
  "Gia Wu",
  "Hal Jones",
];
const rates: (number | null)[][] = [
  [320, 330, 550, 620, null, null, 670, 710],
  [420, 350, null, null, null, null, null, null],
  [330, 290, null, null, null, null, null, null],
  [null, null, 390, 350, 430, null, 415, null],
  [null, null, 300, 440, 375, 345, null, 380],
  [null, 350, null, null, 340, 410, 455, 440],
];
const money = (d: number) => (d < 0 ? "−" : "") + "$" + Math.abs(d).toLocaleString("en-US");
export function crew(root: HTMLElement) {
  const plan = assignment({
    tasks: roles,
    slots: people,
    cost: (r, p) => rates[roles.indexOf(r)][people.indexOf(p)],
  });
  let task = roles[0];
  root.innerHTML = `
    <div class="kicker">02 / Assignment</div>
    <h1>Find a crew that fits.</h1>
    <p class="intro">Choose one person per role. Every suggested hire leaves a full crew available, even for the hardest roles to fill.</p>
    <div class="layout">
      <section class="panel">
        <div class="row"><h2>Hire for <span id="role"></span></h2><button class="link" id="unlock">Release hire</button></div>
        <label for="find" class="muted">Search candidates</label>
        <input type="search" id="find" placeholder="Type a name…" autocomplete="off">
        <div class="row muted"><span>Available hires</span><span>Day rate / crew impact</span></div>
        <div id="suggestions" aria-live="polite"></div>
        <p class="note" id="blocked"></p>
      </section>
      <section class="panel">
        <div class="row"><h2>Full crew</h2><button class="link" id="reset">Reset</button></div>
        <div id="lineup"></div>
        <div class="row total"><span>Daily total</span><strong id="cost"></strong></div>
      </section>
    </div>
    <p class="fine">Select any role to change it. Pinned hires stay fixed. The remaining roles use the cheapest complete assignment. Impact compares the entire crew with the current plan.</p>`;
  const get = (id: string) => root.querySelector<HTMLElement>("#" + id)!;
  const input = root.querySelector<HTMLInputElement>("input")!;
  function suggest() {
    const q = input.value.trim().toLowerCase();
    const options = plan.options(task);
    const matches = options.filter((o) => o.slot.toLowerCase().includes(q)).sort((a, b) => a.cost - b.cost);
    const list = get("suggestions");
    list.replaceChildren();
    if (!matches.length) list.textContent = "No complete crew matches that search.";
    for (const o of matches) {
      const row = document.createElement("button");
      row.className = "hire";
      const delta = o.extraCost === 0 ? "Same total" : (o.extraCost > 0 ? "+" : "") + money(o.extraCost);
      row.innerHTML = `<span class="avatar">${o.slot
        .split(" ")
        .map((x) => x[0])
        .join("")}</span>
        <strong>${o.slot}</strong><span>${money(rates[roles.indexOf(task)][people.indexOf(o.slot)]!)}</span>
        <span class="change">${delta}</span>`;
      row.onclick = () => {
        if (plan.lock(task, o.slot).status === "optimal") {
          task = roles.find((r) => !plan.locks().has(r)) ?? task;
          refresh();
          input.focus();
        }
      };
      list.append(row);
    }
    const excluded = people.find(
      (p, j) =>
        p.toLowerCase().includes(q) &&
        rates[roles.indexOf(task)][j] !== null &&
        !options.some((o) => o.slot === p),
    );
    const note = get("blocked");
    note.textContent = "Each suggestion includes a complete plan for all six roles.";
    if (excluded) {
      const outcome = plan.preview(task, excluded);
      if (outcome.status === "infeasible") {
        const { tasks, slots } = outcome.conflict;
        note.textContent =
          excluded +
          " is qualified but unavailable here. " +
          tasks.join(", ") +
          " would have only " +
          slots.length +
          " eligible people for " +
          tasks.length +
          " roles.";
      }
    }
  }
  function refresh() {
    const result = plan.solve();
    if (result.status !== "optimal") throw new Error(result.reason);
    const locks = plan.locks();
    get("role").textContent = task.toLowerCase();
    get("cost").textContent = money(result.cost);
    get("unlock").hidden = !locks.has(task);
    const lineup = get("lineup");
    lineup.replaceChildren();
    for (const pair of result.pairs) {
      const btn = document.createElement("button");
      btn.className = "role";
      btn.setAttribute("aria-pressed", String(task === pair.task));
      btn.innerHTML = `<span>${pair.task}</span><strong>${pair.slot}</strong><span>${locks.has(pair.task) ? "Pinned" : "Auto"}</span>`;
      btn.onclick = () => {
        task = pair.task;
        refresh();
        input.focus();
      };
      lineup.append(btn);
    }
    input.value = "";
    suggest();
  }
  input.oninput = suggest;
  input.onkeydown = (e) => {
    if (e.key === "Enter") get("suggestions").querySelector("button")?.click();
  };
  get("reset").onclick = () => {
    plan.clear();
    task = roles[0];
    refresh();
  };
  get("unlock").onclick = () => {
    plan.unlock(task);
    refresh();
  };
  refresh();
  return { code, dispose: undefined };
}
