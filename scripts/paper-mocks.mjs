// Made-up prices for the paper trading tests, so that every result is exact.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

export const URL_ = process.env.TERRA_URL ?? "http://127.0.0.1:3300";
export const BTC = "hyperliquid:perp:BTC";
export const MIN = 60_000, HOUR = 60 * MIN;
const MS = { "1m": MIN, "3m": 3 * MIN, "5m": 5 * MIN, "15m": 15 * MIN, "30m": 30 * MIN, "1h": HOUR, "2h": 2 * HOUR, "4h": 4 * HOUR, "6h": 6 * HOUR, "12h": 12 * HOUR, "1d": 24 * HOUR };
export const near = (a, b, d = 0.006) => assert(Math.abs(a - b) <= d, `${a} is not ${b}`);
export const browser = await chromium.launch({ channel: "chrome", headless: true });

/** `dip` is the lowest price inside a minute, for a dip while the app was closed. */
export const market = { last: 50_000, dip: null };
export const wave = (t) => 50_000 + 1_500 * Math.sin(t / (9 * HOUR));
function candles(q) {
  const ms = MS[q.get("res")], limit = Number(q.get("limit")), end = Number(q.get("end") ?? Date.now() + ms);
  const first = Math.ceil(end / ms) * ms - limit * ms;
  const data = Array.from({ length: limit }, (_, i) => first + i * ms).filter((t) => t < end && t <= Date.now()).map((time) => {
    const flat = ms === MIN;
    const open = flat ? market.last : wave(time), close = flat ? market.last : wave(time + ms);
    const { dip } = market;
    const low = dip && dip.at >= time && dip.at < time + ms ? dip.price : Math.min(open, close);
    return { time, open, close, high: Math.max(open, close), low, volume: 5 };
  });
  return { instrumentId: q.get("instrument"), data, hasMore: true, source: "test" };
}

const sockets = new Set();
const send = (ws) => ws.send(JSON.stringify({ channel: "activeAssetCtx", data: { coin: "BTC", ctx: { midPx: String(market.last), markPx: String(market.last), prevDayPx: "49000" } } }));
export const setPrice = async (page, p) => {
  market.last = p;
  for (const ws of sockets) send(ws);
  await page.waitForTimeout(400);
};
export async function context(options, gates = "off") {
  const ctx = await browser.newContext(options);
  ctx.setDefaultTimeout(10_000);
  if (gates === "off") await ctx.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  await ctx.addInitScript(() => localStorage.setItem("terra.visited", "1"));
  await ctx.route(/\/api\/backfill\/klines/, (r) => r.fulfill({ json: candles(new URL(r.request().url()).searchParams) }));
  await ctx.route(/\/api\/markets\/funding/, (r) => {
    const hour = Math.floor(Date.now() / HOUR) * HOUR;
    return r.fulfill({ json: { instrumentId: BTC, data: Array.from({ length: 200 }, (_, i) => ({ time: hour - (199 - i) * HOUR, value: 0.0001 })), hasMore: false, source: "test" } });
  });
  await ctx.routeWebSocket(/api\.hyperliquid\.xyz/, (ws) => {
    sockets.add(ws);
    ws.onMessage((m) => String(m).includes("activeAssetCtx") && send(ws));
    ws.onClose(() => sockets.delete(ws));
  });
  return ctx;
}
const beat = setInterval(() => sockets.forEach((ws) => { try { send(ws); } catch { sockets.delete(ws); } }), 2_000);

export const paper = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("terra:paper:v1")));
export const fills = async (page) => (await paper(page)).ledger.filter((e) => e.kind === "fill");
export async function command(page, name) {
  await page.keyboard.press("Control+k");
  await page.locator("[cmdk-input]").fill(name);
  await page.locator("[cmdk-item]").filter({ hasText: name }).first().click();
}
export async function ready(page) {
  await page.getByRole("status", { name: "Loading TerraCharts" }).waitFor({ state: "detached", timeout: 20_000 });
}
/** Things past the edge of the screen with nothing to scroll. */
export const unreachable = (page) => page.evaluate(() => [...document.querySelectorAll(":is(button, input, select, a)")].filter((e) => {
  const r = e.getBoundingClientRect();
  if (!r.width || (r.left >= -1 && r.right <= innerWidth + 1)) return false;
  for (let a = e.parentElement; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX) && a.scrollWidth > a.clientWidth) return false;
  return true;
}).map((e) => e.getAttribute("aria-label") ?? e.textContent));
/** Picks the Hyperliquid Bitcoin perp in an open market search. */
export async function pickBtc(page) {
  await page.locator("[cmdk-input]").fill("btc hyperliquid");
  await page.locator("[cmdk-item]").filter({ hasText: /Bitcoin.*hyperliquid/i }).first().click();
}
export async function done() {
  clearInterval(beat);
  await browser.close();
}
