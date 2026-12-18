// First visit, settings, profile, alerts, drawing keys, sliders and logos, as a guest.
// SHOTS=<folder> also saves screenshots.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const URL_ = process.env.TERRA_URL ?? "http://127.0.0.1:3300";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  const splash = page.getByRole("status", { name: "Loading TerraCharts" });
  const dialog = page.getByRole("dialog");

  // ---- opening screen
  let t = Date.now();
  await page.goto(`${URL_}/terminal`, { waitUntil: "commit" });
  await splash.waitFor();
  await page.waitForFunction(() => localStorage.getItem("terra.visited"));
  await page.mouse.click(700, 450);
  await page.keyboard.press("x");
  assert(await splash.isVisible(), "a stray click ended the first opening");
  await splash.waitFor({ state: "detached", timeout: 15_000 });
  const first = Date.now() - t;
  assert(first > 1_400, `first opening was cut short (${first} ms)`);
  const again = await context.newPage();
  await again.goto(`${URL_}/terminal`, { waitUntil: "commit" });
  await again.getByRole("button", { name: "Window", exact: true }).waitFor();
  await again.getByRole("status", { name: "Loading TerraCharts" }).waitFor({ state: "detached", timeout: 1_500 });
  await again.close();
  console.log("PASS the opening plays in full once, then gets out of the way");

  // ---- drawing keys
  await page.locator("canvas").first().waitFor();
  const tool = (title) => page.locator(`button[aria-pressed="true"][title^="${title}"]`);
  const box = await page.locator("canvas").first().boundingBox();
  await page.mouse.click(box.x + 200, box.y + 200);
  for (const [key, title] of [["t", "Trend line"], ["h", "Horizontal line"], ["l", "Long position"], ["Alt+KeyF", "Fib retracement"]]) {
    await page.keyboard.press(key);
    await tool(title).waitFor({ timeout: 3_000 }).catch(() => { throw new Error(`${key} did not start ${title}`); });
  }
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await dialog.waitFor();
  await page.keyboard.press("t"); // goes to the search field
  assert.equal(await tool("Trend line").count(), 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  await dialog.getByText("Single-key drawing shortcuts").first().waitFor();
  await shot("shortcuts");
  await dialog.getByRole("switch", { name: "Single-key drawing shortcuts" }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  assert.equal(await tool("Trend line").count(), 0);
  console.log("PASS drawing keys, with a switch to turn them off");

  // ---- settings and profile
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await shot("settings-charts");
  await dialog.getByTitle("#4c8dff").first().click();
  await dialog.getByLabel("Time zone").selectOption("Asia/Tokyo");
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--color-up").trim() === "#4c8dff");
  await page.locator("footer").getByText("Tokyo").waitFor();
  await dialog.getByRole("button", { name: "Profile", exact: true }).click();
  await dialog.getByLabel("Display name").fill("Ada");
  await dialog.getByLabel("Display name").press("Enter");
  await dialog.getByText("Ada", { exact: true }).waitFor();
  await shot("profile");
  await page.reload();
  await page.locator("footer").getByText("Tokyo").waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("terra:settings:v1")));
  assert.deepEqual([saved.displayName, saved.upColor, saved.toolKeys], ["Ada", "#4c8dff", false]);
  console.log("PASS settings apply at once and survive a reload");

  // ---- alerts
  await splash.waitFor({ state: "detached" });
  await page.locator("canvas").first().waitFor();
  await page.getByTitle("Create alert (A)").first().click();
  const level = dialog.getByLabel("Price", { exact: true });
  await dialog.getByRole("button", { name: "+5%" }).click();
  await dialog.getByText(/^Price rises to /).waitFor();
  await shot("alert-new");
  await level.fill("abc");
  await dialog.getByText("Enter a number.").waitFor();
  assert(await dialog.getByRole("button", { name: "Create alert" }).isDisabled());
  await dialog.getByRole("button", { name: "−2%" }).click();
  await dialog.getByText(/^Price falls to /).waitFor();
  await dialog.getByRole("button", { name: "Create alert" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Alerts", exact: true }).click();
  await page.getByText(/^Price falls to /).waitFor();
  await page.getByText(/^Now [\d,.]+/).waitFor();
  await shot("alert-list");
  await page.keyboard.press("Escape");

  // A level that live prices already satisfy goes off on the next tick; one reached an hour ago is found in the candles.
  const bars = await page.evaluate(() => fetch("/api/backfill/klines?instrument=binance:perp:ETHUSDT&res=1m&limit=60").then((r) => r.json()));
  await page.evaluate((high) => {
    const ago = Date.now() - 3_600_000;
    const base = { metric: "price", op: "above", repeat: false, note: "", status: "active", armed: true, createdAt: ago, updatedAt: ago };
    const list = JSON.parse(localStorage.getItem("terra:alerts:v1"));
    list.push(
      { ...base, id: "live", instrumentId: "binance:perp:BTCUSDT", label: "BTC-PERP", value: 1, updatedAt: Date.now() + 60_000, note: "live" },
      { ...base, id: "away", instrumentId: "binance:perp:ETHUSDT", label: "ETH-PERP", value: high, note: "away" },
    );
    localStorage.setItem("terra:alerts:v1", JSON.stringify(list));
    localStorage.setItem("terra:alerts:checked", String(ago));
  }, Math.max(...bars.data.slice(5).map((b) => b.high)));
  await page.reload();
  const toasts = page.getByRole("alert", { name: "Alerts that went off" });
  await toasts.getByText("live", { exact: true }).waitFor({ timeout: 30_000 });
  await toasts.getByText("away", { exact: true }).waitFor({ timeout: 30_000 });
  await shot("alert-fired");
  await page.getByRole("button", { name: /^Alerts, 2 new/ }).click();
  await toasts.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Delete alert" }).first().click();
  const left = await page.evaluate(() => JSON.parse(localStorage.getItem("terra:alerts:v1")).map((a) => [a.status, !!a.deleted, a.seen]));
  assert.equal(left.filter((a) => a[0] === "done").length, 2);
  assert.equal(left.filter((a) => a[1]).length, 1);
  await page.keyboard.press("Escape");
  console.log("PASS alerts go off live and for time away, and can be removed");

  // ---- sliders
  await page.keyboard.press("Meta+k");
  await page.keyboard.type("Open Strategy");
  await page.keyboard.press("Enter");
  const preset = page.locator("select", { hasText: "Presets…" });
  await page.locator("select", { hasText: "ATM" }).last().waitFor({ state: "visible", timeout: 20_000 });
  await preset.selectOption("straddle");
  const iv = page.getByRole("slider", { name: "IV shift" });
  await iv.waitFor({ timeout: 20_000 });
  await iv.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  assert.equal(await iv.inputValue(), "12");
  await page.getByRole("button", { name: "+12 pts" }).waitFor();
  await shot("sliders");
  await page.getByRole("button", { name: "+12 pts" }).click();
  assert.equal(await iv.inputValue(), "0");
  console.log("PASS sliders move by key and reset");

  // ---- logos
  const inst = await page.evaluate(() => fetch("/api/instruments").then((r) => r.json()));
  const bare = [...new Set(inst.filter((i) => !i.logo).map((i) => i.base))];
  const total = new Set(inst.map((i) => `${i.assetClass}:${i.base}`)).size;
  assert(bare.length / total < 0.05, `no logo for ${bare.join(" ")}`);
  const files = [...new Set(inst.map((i) => i.logo).filter(Boolean))];
  const broken = await page.evaluate(async (urls) => {
    const bad = [];
    await Promise.all(Array.from({ length: 24 }, async () => { for (let u; (u = urls.pop()); ) if (!(await fetch(u, { method: "HEAD" })).ok) bad.push(u); }));
    return bad;
  }, files);
  assert.deepEqual(broken, []);
  await page.keyboard.press("Meta+k");
  await page.keyboard.type("gold");
  await page.waitForTimeout(400);
  await shot("search");
  await page.keyboard.press("Escape");
  console.log(`PASS logos: ${total - bare.length} of ${total} assets`);

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
