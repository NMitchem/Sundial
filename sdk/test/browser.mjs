// Run on a host with Chrome installed, or set CHROME_BIN.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch(
  process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" },
);
const errors = [];
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(10000);
  // Start elsewhere: visiting the open view again redraws it without a visible cue to wait for.
  await page.goto(new URL("../demo/index.html#cover", import.meta.url).href);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 860 });
    async function visit(name) {
      await page.getByRole("link", { name, exact: true }).click();
      await page.locator('nav a[aria-current="page"]', { hasText: name }).waitFor();
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        name + " overflow",
      );
    }
    await visit("Render farm");
    await page.locator("#budget").press("Home");
    await page.waitForFunction(() => document.querySelector("#score").textContent === "0");
    await page.locator("#budget").press("End");
    await page.getByText("At capacity", { exact: true }).waitFor();
    await page.locator("#reset").click();
    await page.locator("#source").click();
    await page.getByRole("button", { name: "Close" }).click();
    await visit("Crew finder");
    await page.locator("#find").fill("Alex");
    assert.equal(await page.locator(".hire").count(), 0);
    assert.match(await page.locator("#blocked").innerText(), /Alex/);
    await page.locator("#find").clear();
    for (let i = 0; i < 6; i++) await page.locator(".hire").first().click();
    assert.equal(await page.getByText("Pinned", { exact: true }).count(), 6);
    await visit("Film festival");
    await page.locator("#pin").click();
    await page.getByRole("button", { name: /^Moon,/ }).click();
    assert.match(await page.locator("#impact").innerText(), /Release Tide/);
    await page.locator("#pin").click();
    assert.match(await page.locator("#route").innerText(), /Moon/);
    await visit("Shift cover");
    for (const [i, expected] of ["Unfilled", "$858 → $882", "$858 → $870"].entries()) {
      await page.locator("#caps button").nth(i).click();
      assert.equal(await page.locator("#total").textContent(), expected);
    }
    await visit("Dispatch");
    const fleet = page.locator("#dispatch-total");
    const rank = page.locator("#dispatch-rank");
    const bids = page.locator("#dispatch-count");
    assert.equal(await fleet.textContent(), "+$14");
    assert.equal(await page.locator("#dispatch-direct").textContent(), "−$5");
    assert.equal(await page.locator("#dispatch-indirect").textContent(), "+$19");
    assert.equal(await bids.textContent(), "256 feasible bids");
    await rank.press("ArrowRight");
    assert.equal(await fleet.textContent(), "$0");
    await page.locator("#dispatch-low").click();
    await page.locator("#dispatch-pin").click();
    assert.equal(await page.locator("#dispatch-pin").textContent(), "Release Harbor");
    assert.equal(await fleet.textContent(), "+$14");
    await page.locator("#dispatch-route").selectOption({ label: "Depot" });
    assert.equal(await bids.textContent(), "255 feasible bids");
    await page.locator("#dispatch-remove").click();
    assert.equal(await bids.textContent(), "254 feasible bids");
    await page.locator("#dispatch-undo").click();
    assert.equal(await bids.textContent(), "255 feasible bids");
    await page.locator("#dispatch-undo").click();
    assert.equal(await fleet.textContent(), "+$14");
    await page.locator("#dispatch-best").click();
    assert.equal(await fleet.textContent(), "$0");
    await page.locator("#dispatch-remove").click();
    assert.equal(await bids.textContent(), "255 feasible bids");
    assert.equal(await fleet.textContent(), "+$14");
    assert.equal(await page.locator("#dispatch-others").textContent(), "2 other routes changed");
    assert.equal(await page.locator("#dispatch-moves > div").count(), 3);
    assert.match(await page.locator("#dispatch-status").textContent(), /C-002 can no longer take Harbor/);
    await rank.press("ArrowRight");
    assert.equal(await page.locator("#dispatch-status").textContent(), "");
    await page.locator("#dispatch-reset").click();
    assert.equal(await bids.textContent(), "256 feasible bids");
  }
  await page.goto(new URL("../demo/gpu.html", import.meta.url).href);
  await page.locator("#run").click();
  await page.waitForFunction(() => !document.querySelector("#run").disabled, null, { timeout: 60000 });
  assert.match(await page.locator("#status").innerText(), /agreed/);
  console.log(await page.locator("#device").innerText(), await page.locator("#results").innerText());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
