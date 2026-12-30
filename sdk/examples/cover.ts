import { assignment } from "sundial-live";

const code = `import { assignment } from "sundial-live";

// Jo runs the door, Alex runs the desk, Bea is free.
const staff = assignment({
  tasks: ["Door", "Desk"],
  slots: ["Jo", "Alex", "Bea"],
  cost: (post, person) => {
    if (post === "Door") return {Jo: 100, Alex: 120, Bea: null}[person];
    return {Jo: null, Alex: 90, Bea: 95}[person];
  }
});

console.log(staff.cover("Door", 0)); // No direct cover
const [swap] = staff.cover("Door", 1);
console.log(swap.extraCost); // 25 for the whole change
console.log(swap.pairs); // Alex at Door, Bea at Desk`;

const posts = ["Box office", "Merch", "Lobby", "Bar", "Stage", "Projection"];
const staff = ["Jo", "Mina", "Ren", "Kai", "Noor", "Ivo", "Sol", "Ari"];
const rates = [
  [140, 142, null, 146, null, null, null, null],
  [null, 120, 124, null, null, null, 185, null],
  [null, null, 118, null, null, null, 124, 140],
  [null, null, null, 130, 134, null, null, 148],
  [null, null, null, null, 160, 163, 185, null],
  [null, null, null, null, null, 190, 196, 210],
];
const model = {
  tasks: posts,
  slots: staff,
  cost: (task: string, slot: string) => rates[posts.indexOf(task)][staff.indexOf(slot)],
};
const usd = (x: number) => "$" + x.toLocaleString("en-US");

export function cover(root: HTMLElement) {
  const plan = assignment(model);
  const solved = plan.solve();
  if (solved.status !== "optimal") throw Error(solved.reason);
  const initial = solved;
  root.innerHTML = `
    <div class="kicker">04 / Absence cover</div>
    <h1>Who can cover tonight?</h1>
    <p class="intro">Someone called out at a film premiere. See how much it costs to fill every paid post as you allow more of the team to move.</p>
    <div class="layout">
      <section class="panel">
        <div class="row"><h2>Tonight’s team</h2><button class="link" id="reset">Reset</button></div>
        <label class="muted" for="absent">Unavailable for the entire shift</label>
        <select id="absent">${initial.pairs.map((p, i) => `<option value="${i}">${p.slot} · ${p.task}</option>`).join("")}</select>
        <div class="roster muted"><span>Post</span><span>Original</span><span>Replacement</span><span>Change</span></div>
        <div id="diff"></div>
        <div class="row total"><span>Full shift cost</span><strong id="total"></strong></div>
      </section>
      <section class="panel">
        <h2>How many other posts can change?</h2>
        <div id="caps" role="group" aria-label="Maximum other changes"></div>
        <div id="summary" aria-live="polite"></div>
        <div class="row muted"><span>Cover options</span><span>Full cost increase</span></div>
        <div id="offers"></div>
      </section>
    </div>
    <p class="fine">One person per post. Sol and Ari are on standby. Each option uses the cheapest complete team for that replacement, starting from the original minimum-cost plan. Rates and eligibility are fixed for this shift.</p>`;
  const get = (id: string) => root.querySelector<HTMLElement>("#" + id)!;
  const absent = root.querySelector("select")!;
  let cap = 1,
    choice = 0;
  function refresh() {
    const index = Number(absent.value);
    const { task, slot } = initial.pairs[index];
    const offers = plan.cover(task, cap);
    const active = offers[choice];
    const caps = get("caps");
    caps.replaceChildren();
    for (let k = 0; k < posts.length; k++) {
      const btn = document.createElement("button");
      btn.textContent = String(k);
      btn.setAttribute("aria-pressed", String(k === cap));
      btn.onclick = () => {
        cap = k;
        choice = 0;
        refresh();
        get("caps").querySelectorAll("button")[k].focus();
      };
      caps.append(btn);
    }
    get("diff").innerHTML = initial.pairs
      .map((p, i) => {
        const next = active?.pairs[i];
        const changed = next && p.slot !== next.slot;
        const amount = next ? next.cost - p.cost : 0;
        return `<div class="roster ${changed ? "moved" : ""}"><span>${p.task}</span><span ${p.slot === slot ? 'class="missing"' : ""}>${p.slot}</span><strong>${next?.slot ?? (p.slot === slot ? "Open" : p.slot)}</strong><span>${amount ? "+" + usd(amount) : "—"}</span></div>`;
      })
      .join("");
    get("total").textContent = active ? usd(initial.cost) + " → " + usd(active.cost) : "Unfilled";
    const list = get("offers");
    list.replaceChildren();
    if (!active) {
      const min = Array.from({ length: posts.length }, (_, i) => i).find((k) => plan.cover(task, k).length);
      get("summary").textContent =
        min === undefined
          ? "No eligible team can cover this absence."
          : "No cover at this limit. Allow at least " +
            min +
            " other " +
            (min === 1 ? "post" : "posts") +
            " to change.";
      return;
    }
    const chain = active.moves.map((m) => m.to + " takes " + m.task.toLowerCase());
    get("summary").textContent =
      active.slot +
      " covers " +
      task.toLowerCase() +
      ". " +
      (chain.length ? chain.join(", ") + "." : "Everyone else stays put.");
    offers.forEach((o, i) => {
      const b = document.createElement("button");
      b.className = "role";
      b.setAttribute("aria-pressed", String(i === choice));
      b.innerHTML = `<strong>${o.slot}</strong><span>${o.moves.length ? o.moves.length + " other " + (o.moves.length === 1 ? "move" : "moves") : "Direct"}</span><span>+${usd(o.extraCost)}</span>`;
      b.onclick = () => {
        choice = i;
        refresh();
        get("offers").querySelectorAll("button")[i].focus();
      };
      list.append(b);
    });
  }
  absent.onchange = () => {
    choice = 0;
    refresh();
  };
  get("reset").onclick = () => {
    absent.value = "0";
    cap = 1;
    choice = 0;
    refresh();
  };
  refresh();
  return { code, dispose: undefined };
}
