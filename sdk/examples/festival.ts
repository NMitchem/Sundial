import { schedule } from "sundial-live";

const code = `import { schedule } from "sundial-live";

const day = schedule([
  { id: "Dusk", start: 16, end: 18, value: 8 },
  { id: "Moon", start: 18, end: 20, value: 7 },
  { id: "Tide", start: 17, end: 19, value: 10 }
]);

console.log(day.solve().ids); // ["Dusk", "Moon"]
day.lock("Moon");
console.log(day.preview("Tide").status); // "infeasible"
console.log(day.repair("Tide").release); // ["Moon"]`;
const shows = [
  { id: "June", start: 10, end: 12, value: 7 },
  { id: "Orbit", start: 13, end: 15, value: 6 },
  { id: "Dusk", start: 16, end: 18, value: 8 },
  { id: "Moon", start: 18, end: 20, value: 7 },
  { id: "Fern", start: 20, end: 22, value: 6 },
  { id: "Cove", start: 11, end: 14, value: 10 },
  { id: "Reeds", start: 14, end: 16, value: 8 },
  { id: "Tide", start: 17, end: 19, value: 10 },
  { id: "Glass", start: 19, end: 22, value: 10 },
  { id: "Pulse", start: 10, end: 13, value: 9 },
  { id: "After", start: 13, end: 17, value: 9 },
  { id: "Iris", start: 17, end: 20, value: 8 },
  { id: "Heat", start: 20, end: 22, value: 9 },
];
export function festival(root: HTMLElement) {
  const day = schedule(shows);
  let selected = "Tide";
  const hour = (n: number) => n + ":00";
  root.innerHTML = `
    <div class="kicker">03 / Scheduling</div>
    <h1>Make the most of festival day.</h1>
    <p class="intro">Pick a film to see what it displaces. Pin favorites and Sundial fills the gaps with the highest scoring screenings.</p>
    <section class="panel schedule">
      <div class="row"><h2>Three screens · One pass</h2><button class="link" id="reset">Reset</button></div>
      <div class="timeline">
        <div class="times">${[10, 12, 14, 16, 18, 20].map((t) => "<span>" + hour(t) + "</span>").join("")}</div>
        ${["Grand", "Studio", "Annex"].map((s, i) => `<div class="screen">${s}</div><div class="track" id="track${i}"></div>`).join("")}
      </div>
      <div class="vizkey"><span>Best plan</span><span>Pinned</span><span>Other screenings</span></div>
    </section>
    <div class="pair">
      <section class="panel"><h2 id="choice"></h2><p class="note" id="impact" aria-live="polite"></p>
        <button class="primary" id="pin"></button>
      </section>
      <section class="panel"><div class="row"><h2>Your day</h2><strong id="value"></strong></div>
        <div id="route"></div>
      </section>
    </div>
    <p class="fine">Scores are your personal ratings out of ten. Screenings can run back to back. Add travel time to the end of each show if you need a buffer.</p>`;
  const get = (id: string) => root.querySelector<HTMLElement>("#" + id)!;
  const buttons = shows.map((s, i) => {
    const b = document.createElement("button");
    b.className = "film";
    b.style.gridColumn = s.start - 9 + " / " + (s.end - 9);
    b.innerHTML = "<strong>" + s.id + "</strong><span>" + s.value + " pts</span>";
    b.onclick = () => {
      selected = s.id;
      update();
    };
    get("track" + (i < 5 ? 0 : i < 9 ? 1 : 2)).append(b);
    return b;
  });
  function update() {
    const result = day.solve();
    const locks = day.locks();
    const chosen = shows.find((s) => s.id === selected)!;
    shows.forEach((s, i) => {
      const state = locks.includes(s.id) ? "pinned" : result.ids.includes(s.id) ? "planned" : "other";
      buttons[i].dataset.state = state;
      buttons[i].setAttribute("aria-pressed", String(s.id === selected));
      buttons[i].setAttribute(
        "aria-label",
        s.id + ", " + s.start + " to " + s.end + ", " + s.value + " points, " + state,
      );
    });
    get("value").textContent = result.value + " points";
    get("route").innerHTML = result.ids
      .map((id) => {
        const s = shows.find((s) => s.id === id)!;
        return `<span><b>${hour(s.start)}</b> ${s.id}</span>`;
      })
      .join("");
    const preview = day.preview(selected);
    const repair = preview.status === "infeasible" ? day.repair(selected) : null;
    const proposal = preview.status === "optimal" ? preview : repair!.result;
    const lost = result.ids.filter((x) => !proposal.ids.includes(x));
    const delta = proposal.value - result.value;
    const pinned = locks.includes(selected);
    get("choice").textContent = chosen.id + " · " + hour(chosen.start) + "–" + hour(chosen.end);
    get("impact").textContent = pinned
      ? "Pinned. Release this film to consider other screenings."
      : (repair ? "Release " + repair.release.join(" and ") + " first. " : "") +
        (lost.length ? "Replaces " + lost.join(", ") + ". " : "Fits the current plan. ") +
        "New score " +
        proposal.value +
        " (" +
        (delta > 0 ? "+" : "") +
        delta +
        ").";
    get("pin").textContent = pinned
      ? "Unpin " + selected
      : repair
        ? "Swap pins for " + selected
        : "Pin " + selected;
    get("pin").onclick = () => {
      if (pinned) day.unlock(selected);
      else {
        if (repair) for (const x of repair.release) day.unlock(x);
        day.lock(selected);
      }
      update();
    };
  }
  get("reset").onclick = () => {
    day.clear();
    selected = "Tide";
    update();
  };
  update();
  return { code, dispose: undefined };
}
