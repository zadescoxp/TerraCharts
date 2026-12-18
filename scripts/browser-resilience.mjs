// Breaks feeds, history requests and windows on purpose. Needs the development server (npm run dev),
// which exposes the chart instance to tests.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const url = process.env.TERRA_URL ?? "http://127.0.0.1:3300";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const KLINES = /\/api\/backfill\/klines/;

async function open(prepare) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  const page = await context.newPage();
  await page.addInitScript(() => document.addEventListener("terra:chart-ready", (e) => (window.__chart = e.detail)));
  await prepare(page);
  await page.goto(`${url}/terminal`);
  return page;
}
const times = (page) => page.evaluate(() => window.__chart?.getDataList().map((b) => b.timestamp) ?? []);
const hasBars = (page, n = 1) => page.waitForFunction((min) => (window.__chart?.getDataList().length ?? 0) >= min, n, { timeout: 60_000 });

async function reconnect() {
  const MINUTE = 60_000;
  let stale = true;
  const sockets = [];
  const page = await open(async (p) => {
    await p.routeWebSocket(/binance/, (ws) => void sockets.push(ws)); // opens, then stays silent
    await p.route(KLINES, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (stale) body.data = body.data.slice(0, -5); // as if loaded five minutes ago
      await route.fulfill({ response, json: body });
    });
  });
  await hasBars(page);
  await page.getByRole("button", { name: "1m", exact: true }).click();
  await page.waitForFunction((m) => {
    const d = window.__chart.getDataList();
    return d.length > 2 && d.at(-1).timestamp - d.at(-2).timestamp === m;
  }, MINUTE, { timeout: 60_000 });
  const before = await times(page);
  stale = false;
  for (const ws of sockets) await ws.close();
  await page.waitForFunction((n) => window.__chart.getDataList().length >= n, before.length + 5, { timeout: 30_000 });
  const after = await times(page);
  assert(after.every((t, i) => !i || t - after[i - 1] === MINUTE), "gap in the candles");
  assert(Date.now() - after.at(-1) < 2 * MINUTE);
  console.log("PASS candles missed while disconnected are filled in", before.length, "->", after.length);
}

async function history() {
  let failInit = true, failOlder = 4, older = 0;
  const page = await open((p) => p.route(KLINES, (route) => {
    const isOlder = new URL(route.request().url()).searchParams.has("end");
    if (isOlder) older++;
    if (isOlder ? failOlder-- > 0 : failInit) return route.fulfill({ status: 502, json: { error: "test outage" } });
    return route.continue();
  }));
  await page.getByText(/did not return candles\. Trying again/).waitFor({ timeout: 60_000 });
  failInit = false;
  await hasBars(page, 500); // a live bar alone can arrive before the history
  console.log("PASS chart recovers by itself from a failed first load");
  const before = (await times(page)).length;
  await page.evaluate(() => window.__chart.scrollToDataIndex(0));
  await hasBars(page, before + 1);
  assert(older >= 5, "the failed requests were never made");
  const after = await times(page);
  assert(after.length > before, "history stayed closed after an outage");
  assert(after.every((t, i) => !i || t > after[i - 1]));
  console.log("PASS history pages again after an outage", before, "->", after.length, `(${older} requests)`);
}

async function windows() {
  const page = await open(() => {});
  await hasBars(page);
  await page.waitForFunction(() => localStorage.getItem("terra.layout.v1")?.includes("market-watch"));
  // Damage one window's saved settings, as a bad release or a hand edit could. Written as
  // the page loads, because the terminal saves its layout again when it closes.
  const saved = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("terra.layout.v1"));
    for (const p of Object.values(s.layout.panels)) if (p.params.panelType === "chart") p.params.compare = 5;
    return JSON.stringify(s);
  });
  await page.addInitScript((s) => localStorage.setItem("terra.layout.v1", s), saved);
  await page.reload();
  await page.getByText("Chart stopped working").waitFor({ timeout: 60_000 });
  await page.getByText("Ethereum").first().waitFor({ timeout: 60_000 });
  await page.getByText("Max pain").first().waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Restart window" }).waitFor();
  console.log("PASS one failing window leaves the others running");
}

async function outage() {
  const page = await open((p) => p.route(/\/api\/(health|markets|options)/, (route) => route.abort()));
  await page.getByText("Cannot reach the server. Prices may be out of date").waitFor({ timeout: 60_000 });
  await hasBars(page);
  await page.unroute(/\/api\/(health|markets|options)/);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.getByText("Prices live").waitFor({ timeout: 60_000 });
  console.log("PASS an outage is shown and clears");
}

async function feeds() {
  const all = await (await fetch(`${url}/api/instruments`)).json();
  const venues = ["binance", "bybit", "okx", "deribit", "hyperliquid", "bitget", "gate"];
  const ids = venues.map((v) => all.find((i) => i.venue === v && i.kind === "perp" && i.base === "BTC" && (i.linear || v === "deribit"))?.id);
  assert(ids.every(Boolean), `missing a BTC perp: ${ids}`);
  const page = await open((p) => p.addInitScript((list) => localStorage.setItem("terra:watchlist:v1", JSON.stringify(list)), ids));
  const receiving = () => page.evaluate(() => window.__terraLive?.().filter((s) => s.receiving).map((s) => s.id.split("|")[0]) ?? []);
  let got = [];
  for (let i = 0; i < 90; i++) {
    got = await receiving();
    if (venues.every((v) => got.includes(v))) break;
    await page.waitForTimeout(500);
  }
  assert.deepEqual(venues.filter((v) => !got.includes(v)), [], "venues without live data");
  console.log("PASS all seven venues stream live data");
}

try {
  const results = await Promise.allSettled([reconnect(), history(), windows(), outage(), feeds()]);
  const failed = results.filter((r) => r.status === "rejected");
  for (const f of failed) console.error("FAIL", f.reason);
  assert.equal(failed.length, 0);
} finally {
  await browser.close();
}
