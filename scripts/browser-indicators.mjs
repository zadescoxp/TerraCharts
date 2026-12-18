// Run against npm run dev with gates off. Playwright discards its profile on exit.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const failures = [];
const unavailable = [];
const feed = { OI: "oi", FUNDING: "funding", PFUNDING: "premium", LSR: "lsr", BASIS: "index", LIQ: "liquidations" };
const points = new Map();

try {
  const page = await browser.newPage({ viewport: { width: 1540, height: 970 } });
  await page.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("response", async (response) => {
    const kind = new URL(response.url()).pathname.match(/^\/api\/backfill\/(\w+)$/)?.[1];
    if (!kind) return;
    const json = await response.json().catch(() => null);
    points.set(kind, (points.get(kind) ?? 0) + (json?.data?.length ?? 0));
  });
  await page.addInitScript(() => {
    document.addEventListener("terra:chart-ready", (e) => {
      window.chart = e.detail;
    });
    // VPVR draws directly into the canvas. It intentionally has no numeric figures.
    const fill = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, width, height) {
      if (window.trackProfile && width > 0 && height > 0 && /0\.(32|14)\)$/.test(this.fillStyle)) {
        window.profilePainted = true;
      }
      return fill.call(this, x, y, width, height);
    };
  });
  await page.goto(`${process.env.TERRA_URL ?? "http://127.0.0.1:3300"}/terminal`, { timeout: 45000 });
  await page.waitForFunction(() => window.chart?.getDataList().length >= 100, null, { timeout: 30000 });
  const open = () => page.locator('button[title="Indicators"]').first().click();
  await open();
  const options = page.locator("button.group > span:first-child");
  const names = await options.evaluateAll((items) =>
    items.map((item) => item.textContent).filter((s) => /^[A-Z]+$/.test(s)));
  assert(names.includes("AVWAP") && names.includes("RSI") && names.includes("BASIS"));
  // Remove defaults so every item (including VOL) is added via the dialog.
  const remove = async () => {
    await page.locator('button[title="Remove"]').first().evaluate((button) => button.click());
    await page.waitForFunction(() => !window.chart.getIndicators().length);
  };
  if (await page.evaluate(() => window.chart.getIndicators().length)) await remove();

  // Test liquidation history on a venue that supplies it. Keep it last so
  // other derivatives retain the default chart's Binance data source.
  names.sort((a, b) => Number(a === "LIQ") - Number(b === "LIQ"));
  for (const name of names) {
    if (name === "LIQ") {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Control+k");
      await page.locator("input[cmdk-input]").fill("btc gate");
      const ticker = "gate:perp:BTC_USDT";
      await page.locator(`[cmdk-item][data-value="${ticker}"]`).click();
      await page.waitForFunction((id) => window.chart.getSymbol()?.ticker === id &&
        window.chart.getDataList().length >= 100, ticker, { timeout: 20000 });
      await open();
    }
    await page.getByText(name, { exact: true }).and(options).click();
    if (name === "AVWAP") {
      await page.waitForFunction(() => window.chart.getOverlays().some((o) => o.name === "anchoredVwap"));
      const { x, y } = await page.evaluate(() => {
        const rect = window.chart.getDom("candle_pane", "main").getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
      await page.waitForFunction(() => window.chart.getOverlays().some(
        (o) => o.name === "anchoredVwap" && o.points.some((p) => Number.isFinite(p.timestamp))));
      await open();
      console.log("AVWAP anchored");
      continue;
    }
    await page.waitForFunction((n) => window.chart.getIndicators().some((i) => i.name === n), name);
    if (name === "VPVR") await page.evaluate(() => { window.trackProfile = true; window.chart.resize(); });
    try {
      await page.waitForFunction((n) => {
        const ind = window.chart.getIndicators().find((i) => i.name === n);
        if (n === "VPVR") return window.profilePainted;
        if (!ind?.result.length) return false;
        if (n === "MA") {
          const bars = window.chart.getDataList();
          const expected = bars.slice(-6, -1).reduce((total, bar) => total + bar.close, 0) / 5;
          return Object.values(ind.result.at(-2)).some((value) => Math.abs(value - expected) < 0.0001);
        }
        // These custom canvas renderers expose values outside standard figure metadata.
        const keys = n === "ZIGZAG" ? ["zz"]
          : n === "PIVOTS" ? ["P", "R1", "R2", "R3", "S1", "S2", "S3"]
          : ind.figures.map(({ key }) => key);
        return keys.length > 0 && keys.every((key) => ind.result.some((row) => Number.isFinite(row?.[key])));
      }, name, { timeout: feed[name] ? 15000 : 3000 });
      console.log(name, "OK");
    } catch {
      if (feed[name] && points.get(feed[name]) === 0) unavailable.push(name);
      else failures.push(name + " had no computed values");
    }
    await remove();
  }
  assert(names.includes("LIQ"), "Liquidations missing from the catalog");
  console.log(names.length, "entries tested", { unavailable, failures });
  assert.deepEqual(failures, []);
  assert.deepEqual(unavailable, [], "Indicators missing feed data");
} finally {
  await browser.close();
}
