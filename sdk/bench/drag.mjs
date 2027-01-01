// Drag the render farm's budget for 30 seconds, then hire crews, in real Chrome.
//
//   npm run demo && node bench/drag.mjs            no window, no real display
//   npm run demo && node bench/drag.mjs --show     a window on this display
//
// Add --seconds 5 for a short try, or --out FILE for every sample. Keep the
// window in front and the pointer off it while it runs. A drag that's cut short
// fails. The page under test isn't changed. We listen from outside it.
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const flag = (name, other) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other);
const seconds = Number(flag("--seconds", 30)), show = process.argv.includes("--show");
const at = (a, p) => [...a].sort((x, y) => x - y)[Math.max(0, Math.ceil(p * a.length) - 1)];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const browser = await chromium.launch({ ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" }), headless: !show });

// `edit` events change the plan. `result` is rewritten once the new plan is checked and on the page.
function listen({ edit, selector, result }) {
  const log = (window.log = { edits: [], results: [], frames: [], long: [], released: [] });
  // The real pointer over the window can let go of the slider. Nothing is edited after that.
  for (const type of ["pointermove", "pointerup", "pointercancel"]) document.addEventListener(type, (e) => e.buttons || log.released.push(e.timeStamp), true);
  document.addEventListener(edit, (e) => e.target.closest(selector) && log.edits.push(e.timeStamp), true);
  new MutationObserver(() => log.results.push(performance.now())).observe(document.querySelector(result), { childList: true, characterData: true, subtree: true });
  new PerformanceObserver((list) => list.getEntries().forEach((e) => log.long.push([e.startTime, e.duration]))).observe({ type: "long-animation-frame" });
  // Chrome says when a frame was due. It may run later, so note both.
  const tick = (due) => (log.frames.push([due, performance.now()]), requestAnimationFrame(tick));
  requestAnimationFrame(tick);
}

function report(log, sent) {
  const { frames } = log, refresh = at(frames.slice(1).map(([due], i) => due - frames[i][0]), 0.5), latency = [], late = [];
  let e = 0, f = 0;
  for (const done of log.results) {
    // Several edits can share one result. Time it from the oldest.
    const first = log.edits[e];
    if (first === undefined || first > done) continue;
    while (log.edits[e] <= done) e++;
    latency.push(done - first);
    while (frames[f + 1]?.[1] <= done) f++;
    // It has to be finished before the refresh after the frame it ran in, and that refresh has to happen.
    if (frames[f + 1]) late.push(done > frames[f][0] + refresh || frames[f + 1][0] - frames[f][0] > 1.5 * refresh);
  }
  const span = [log.edits[0], log.results.at(-1)], during = (t) => t >= span[0] && t <= span[1];
  return {
    refreshMs: refresh, sent, edits: log.edits.length, results: latency.length, unanswered: log.edits.length - e,
    p50: at(latency, 0.5), p95: at(latency, 0.95), max: at(latency, 1),
    onTime: late.filter((x) => !x).length / late.length,
    longFrames: frames.filter(([, ran], i) => i && during(ran) && ran - frames[i - 1][1] > 1.5 * refresh).length, frames: frames.filter(([, ran]) => during(ran)).length,
    over50ms: log.long.filter(([t]) => during(t)).length, seconds: (span[1] - span[0]) / 1000,
  };
}

async function open(hash) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(10000);
  await page.goto(new URL(`../demo/index.html#${hash}`, import.meta.url).href);
  await page.bringToFront();
  return page;
}

// `--interrupt` lets go halfway, or freezes the slider, to check that we notice.
const interrupt = { release: (page) => page.mouse.up(), freeze: (page) => page.evaluate(() => (document.querySelector("#budget").disabled = true)) }[flag("--interrupt")];

async function drag() {
  const page = await open("farm"), box = await page.locator("#budget").boundingBox(), y = box.y + box.height / 2;
  const x = (t) => box.x + box.width * (0.5 + 0.46 * Math.sin(t * 1.7) * Math.cos(t * 0.31));
  await page.mouse.move(x(0), y);
  await page.mouse.down();
  await page.evaluate(listen, { edit: "input", selector: "#budget", result: "#amount" });
  await sleep(500);
  let sent = 0, checked = 0;
  const start = performance.now(), passed = () => (performance.now() - start) / 1000;
  const held = async () => {
    const quiet = await page.evaluate(() => (window.log.released.length ? Infinity : performance.now() - (window.log.edits.at(-1) ?? -Infinity)));
    if (quiet > 1000) throw new Error(`The drag was interrupted about ${passed().toFixed(0)} s in. The real pointer may have taken over. Keep it off the window and run this again`);
  };
  while (passed() < seconds) {
    await page.mouse.move(x(passed()), y);
    sent++;
    if (interrupt && passed() > seconds / 2) await interrupt(page);
    if (passed() > checked + 1) (checked = passed(), await held());
    await sleep(4);
  }
  await held();
  await page.mouse.up();
  await sleep(300);
  const log = await page.evaluate(() => window.log);
  // The last position has to be the one on the page.
  const shown = await page.evaluate(() => [document.querySelector("#budget").value, document.querySelector("#amount").textContent.replace(/\D/g, "")]);
  if (shown[0] !== shown[1]) throw new Error(`The slider says ${shown[0]} and the page says ${shown[1]}`);
  await page.close();
  return [log, report(log, sent)];
}

async function hire() {
  const page = await open("crew");
  await page.evaluate(listen, { edit: "click", selector: ".hire", result: "#lineup" });
  await sleep(500);
  let sent = 0;
  for (let crew = 0; crew < Math.max(2, seconds / 2); crew++) {
    for (let role = 0; role < 6; role++) {
      await page.locator(".hire").nth(crew % 2 ? 0 : -1).click();
      sent++;
    }
    if ((await page.getByText("Pinned", { exact: true }).count()) !== 6) throw new Error("A hire was lost");
    await page.locator("#reset").click();
  }
  await sleep(300);
  const log = await page.evaluate(() => window.log);
  await page.close();
  return [log, report(log, sent)];
}

try {
  const out = { chrome: browser.version(), window: show, seconds };
  const samples = {};
  for (const [name, run] of Object.entries({ drag, hire })) [samples[name], out[name]] = await run();
  for (const name of ["drag", "hire"]) out[name].passes = out[name].p95 < 10 && out[name].onTime >= 0.95 && out[name].unanswered === 0;
  console.log(JSON.stringify(out, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v), 2));
  if (flag("--out")) writeFileSync(flag("--out"), JSON.stringify({ ...out, samples }));
} finally {
  await browser.close();
}
