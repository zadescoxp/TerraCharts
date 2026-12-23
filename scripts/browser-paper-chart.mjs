// The paper trading panel under the charts, orders placed and moved on the chart, and algos at the side.
// SHOTS=<folder> also saves screenshots.
import assert from "node:assert/strict";
import { BTC, URL_, command, context, done, fills, near, paper, pickBtc, ready, setPrice, unreachable } from "./paper-mocks.mjs";

const saved = JSON.stringify({ account: { id: "a", start: 10_000, startedAt: Date.now() - 1_000, base: { cash: 10_000, positions: {}, books: {}, trades: [] }, through: 0 }, ledger: [], orders: [] });
const errors = [];
const shot = (name, p) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
async function start(options) {
  const ctx = await context(options);
  await ctx.addInitScript((s) => localStorage.getItem("terra:paper:v1") ?? localStorage.setItem("terra:paper:v1", s), saved);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${URL_}/terminal`);
  await ready(page);
  await page.waitForFunction((id) => window.__terraLive && fetch("/api/instruments?venue=hyperliquid").then((r) => r.json()).then((l) => l.some((i) => i.id === id)), BTC);
  // The option chain has a Binance button of its own.
  await page.locator(".dv-groupview").first().getByRole("button", { name: /binance|Select market/i }).click();
  await pickBtc(page);
  await page.getByRole("group", { name: "Paper trade BTC-PERP" }).waitFor();
  // Until candles are drawn, a height on the chart means no price.
  await page.waitForTimeout(1_500);
  return page;
}
const openOrders = async (page) => (await paper(page)).orders.filter((o) => o.status === "open");
const middle = async (l) => { const b = await l.boundingBox(); return { x: b.x + 20, y: b.y + b.height / 2 }; };
async function drag(page, line, dy) {
  const { x, y } = await middle(line);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
}

try {
  const page = await start({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const line = (name) => page.getByRole("group", { name, exact: true });
  const bar = page.getByRole("group", { name: "Paper trade BTC-PERP" });
  const said = page.getByRole("status", { name: "Paper order", exact: true });
  const dock = page.locator('section[aria-label="Paper trading"]');
  const side = page.locator('section[aria-label="Algos"]');
  const chart = page.locator(".dv-groupview").first();
  const height = async () => (await chart.boundingBox()).height;

  // ---- market orders from the chart
  await bar.getByLabel("Order size in dollars").fill("");
  await bar.getByRole("button", { name: "Buy", exact: true }).click();
  await said.getByText("Enter a size above zero.").waitFor();
  await bar.getByLabel("Order size in dollars").fill("2000");
  await bar.getByRole("button", { name: "Buy", exact: true }).click();
  await said.getByText("Bought 0.04 BTC at 50,025.").waitFor();
  await setPrice(page, 50_500);
  await line("Long 0.04").getByText("+$19.00").waitFor(); // 0.04 x (50,500 - 50,025)
  console.log("PASS the chart buys at market and shows the profit");

  // ---- the panel leaves the windows in view
  const tabs = await page.locator(".dv-tab").allInnerTexts(), before = await height();
  await bar.getByRole("button", { name: "Positions and orders" }).click();
  await dock.getByRole("form", { name: "Paper order" }).waitFor();
  await dock.getByRole("button", { name: "Close BTC-PERP" }).waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(await page.locator(".dv-tab").allInnerTexts(), tabs, "opened a window");
  assert(await height() >= Math.min(before, 340), "the chart lost its height");
  await shot("dock", page);
  const tall = (await dock.boundingBox()).height;
  const grip = await dock.getByRole("separator").boundingBox();
  await page.mouse.move(grip.x + 300, grip.y + 4);
  await page.mouse.down();
  await page.mouse.move(grip.x + 300, grip.y - 56, { steps: 4 });
  await page.mouse.up();
  near((await dock.boundingBox()).height, tall + 60, 1);
  await dock.getByRole("separator").dblclick();
  near((await dock.boundingBox()).height, tall, 1);
  console.log("PASS the panel opens under the charts, and can be resized");

  // ---- stop and target: add, drag, refuse, remove
  await line("Long 0.04").getByRole("button", { name: "Add a stop loss" }).click();
  await line("Long 0.04").getByRole("button", { name: "Add a take profit" }).click();
  await line("Take profit").waitFor();
  const levels = async () => (await paper(page)).ledger.filter((e) => e.kind === "levels").map((e) => [e.sl, e.tp]).at(-1);
  assert.deepEqual(await levels(), [49_490, 52_520]); // 2% and 4% away
  await page.waitForTimeout(300);
  await drag(page, line("Stop loss"), -12);
  const [sl] = await levels();
  assert(sl > 49_490 && sl < 50_500, `stop at ${sl}`);
  await dock.getByText(new RegExp(sl.toLocaleString("en-US"))).waitFor(); // the list follows
  await drag(page, line("Stop loss"), -60);
  await said.getByText("The stop loss has to be below the price.").waitFor();
  assert.equal((await levels())[0], sl);
  await line("Take profit").getByRole("button", { name: "Remove the take profit" }).click();
  await line("Take profit").waitFor({ state: "detached" });
  assert.deepEqual(await levels(), [sl, undefined]);
  console.log("PASS a stop is dragged on the chart, and refused past the price");

  // ---- orders at a price
  const from = await middle(line("Long 0.04"));
  await page.mouse.click(from.x + 400, from.y + 12, { button: "right" });
  await page.getByRole("button", { name: /^Sell stop/ }).waitFor();
  await shot("chart-menu", page);
  await page.getByRole("button", { name: /^Buy limit/ }).click();
  let [o] = await openOrders(page);
  assert(o.type === "limit" && o.side === 1 && o.price < 50_500, JSON.stringify(o));
  near(o.qty * o.price, 2_000, 2);
  const buy = page.getByRole("group", { name: /^Buy limit/ });
  await drag(page, buy, 8);
  const [moved] = await openOrders(page);
  assert(moved.id === o.id && moved.price < o.price, "the order did not move");
  await buy.getByRole("button", { name: "Cancel this order" }).click();
  await buy.waitFor({ state: "detached" });
  assert.equal((await openOrders(page)).length, 0);
  // The + beside the price scale, above the price this time.
  const canvas = await page.evaluate(() => {
    const r = [...document.querySelectorAll(".dv-groupview canvas")].map((c) => c.getBoundingClientRect()).find((r) => r.width > 300);
    return { right: r.right, top: r.top };
  });
  const above = (await middle(line("Long 0.04"))).y - 45;
  await page.mouse.move(canvas.right - 100, above);
  await page.mouse.move(canvas.right - 12, above, { steps: 3 });
  await page.mouse.click(canvas.right - 12, above);
  await page.getByRole("button", { name: /^Sell limit/ }).click();
  [o] = await openOrders(page);
  assert(o.type === "limit" && o.side === -1 && o.price > 50_500, JSON.stringify(o));
  await dock.getByRole("tab", { name: "Orders 1" }).waitFor();
  await shot("chart-lines", page);
  await page.getByRole("group", { name: /^Sell limit/ }).getByRole("button", { name: "Cancel this order" }).click();
  await line("Long 0.04").getByRole("button", { name: "Close this position" }).click();
  await dock.getByText("No open positions").waitFor();
  assert.equal((await fills(page)).length, 2);
  console.log("PASS orders are placed, moved and cancelled on the chart");

  // ---- algos at the side, or as a window
  await command(page, "Build an algo");
  await side.getByRole("form", { name: "Algo setup" }).waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(await page.locator(".dv-tab").allInnerTexts(), tabs, "opened a window");
  assert.deepEqual(await unreachable(page), []);
  await shot("side", page);
  await side.getByRole("button", { name: "Open as a window" }).click();
  await page.locator(".dv-tab", { hasText: "Algos" }).waitFor();
  assert.equal(await side.count(), 0);
  await page.getByRole("button", { name: "Move to the side" }).click();
  await side.waitFor();
  assert.deepEqual(await page.locator(".dv-tab").allInnerTexts(), tabs);
  await page.reload();
  await ready(page);
  await Promise.all([dock.waitFor(), side.waitFor()]);
  await side.getByRole("button", { name: "Hide algos" }).click();
  await dock.getByRole("button", { name: "Hide paper trading" }).click();
  assert.equal(await dock.count() + await side.count(), 0);
  console.log("PASS algos open at the side, and both panels are remembered");

  // ---- the setting
  await command(page, "Open Paper trading");
  await dock.getByRole("button", { name: "Paper trading settings" }).click();
  await page.getByRole("switch", { name: "Trade on charts" }).click();
  await page.keyboard.press("Escape");
  await bar.waitFor({ state: "detached" });
  console.log("PASS the buttons on charts can be turned off");

  // ---- a phone
  const phone = await start({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await phone.getByRole("group", { name: "Paper trade BTC-PERP" }).getByRole("button", { name: "Sell", exact: true }).tap();
  await phone.getByRole("group", { name: "Short 0.0198", exact: true }).waitFor(); // $1,000 at 50,500
  await shot("phone-chart", phone);
  await phone.getByRole("button", { name: "Positions and orders" }).tap();
  await phone.getByRole("tab", { name: "Positions 1" }).tap();
  assert(await phone.getByRole("group", { name: "Short 0.0198", exact: true }).isVisible(), "the chart is covered");
  assert.deepEqual(await unreachable(phone), []);
  await shot("phone-dock", phone);
  console.log("PASS a phone shows the panel under the chart");
  assert.deepEqual(errors, []);
} finally {
  await done();
}
