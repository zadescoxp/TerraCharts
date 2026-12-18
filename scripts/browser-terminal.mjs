// Run with the default guest layout in a disposable Chrome context.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 740 } });
  await page.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${process.env.TERRA_URL ?? "http://127.0.0.1:3300"}/terminal`);
  await page.locator("td.cursor-pointer").first().waitFor();
  await page.getByRole("button", { name: "Window", exact: true }).click();
  const result = await page.evaluate(() => {
    const all = [...document.querySelectorAll("*")];
    const containers = all.filter(e => e.clientWidth && e.clientHeight && ["X", "Y"].some(
      axis => /auto|scroll/.test(getComputedStyle(e)["overflow" + axis])));
    const visible = containers.filter(e => getComputedStyle(e).scrollbarWidth !== "none" ||
      getComputedStyle(e, "::-webkit-scrollbar").display !== "none");
    const custom = all.filter(e => e.classList.contains("dv-scrollbar") && getComputedStyle(e).display !== "none");
    const test = (prop, dim) => containers.filter(e => e["scroll" + dim] > e["client" + dim] + 2)
      .filter(e => {
        const old = e[prop];
        e[prop] = old ? 0 : 20;
        const moved = old !== e[prop];
        e[prop] = old;
        return moved;
      }).length;
    return { visible: visible.length + custom.length, horizontal: test("scrollLeft", "Width"), vertical: test("scrollTop", "Height") };
  });
  assert.equal(result.visible, 0);
  assert(result.horizontal > 0 && result.vertical > 0);
  console.log("Scroll containers", result);
  await page.getByRole("button", { name: "Window", exact: true }).click();

  // Alt-click isolates Bybit. Pick a contract near the middle of the chain.
  await page.locator('button[title^="Bybit:"]').click({ modifiers: ["Alt"] });
  const cells = page.locator("td.cursor-pointer");
  await cells.first().waitFor();
  const history = page.waitForResponse(r => {
    const url = new URL(r.url());
    return url.pathname === "/api/options/history" && url.searchParams.get("instrument")?.startsWith("bybit:option:");
  });
  await cells.nth(Math.floor((await cells.count()) / 2)).click();
  const response = await history;
  assert.equal(response.status(), 200);
  const { data, coverage, instrumentId } = await response.json();
  assert.equal(coverage.partial, true);
  assert.equal(coverage.method, "recent-trades");
  assert(data.every((bar, i) => bar.volume > 0 && (i === 0 || data[i - 1].time < bar.time)));
  if (data.length) await page.getByTitle("Show Bybit price history").waitFor();
  else await page.getByText("No recent Bybit prints available").waitFor();
  console.log(instrumentId, coverage.trades, "trades", data.length, "hourly bars");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
