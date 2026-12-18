// Node >=22.18, Google Chrome, and a running TerraCharts server.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { TOOL_GROUPS } from "../src/charting/tools.ts";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const single = new Set(["hline", "vline", "priceLine", "avwap", "note", "annotation"]);
const triple = new Set(["parallel", "priceChannel", "fibExt", "triangle", "curve"]);
const storageKey = "terra:drawings:v1:binance:perp:BTCUSDT";
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1024 } });
  await page.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  const button = title => page.locator(`button[title^="${title}"]`).first();
  const drawings = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), storageKey);
  const bars = page.waitForResponse(r => r.url().includes("/api/backfill/klines") && r.ok());
  await page.goto(`${process.env.TERRA_URL ?? "http://127.0.0.1:3300"}/terminal`);
  assert.ok((await (await bars).json()).data.length, "No candle history");
  await page.getByText("BTC · 1h", { exact: true }).first().waitFor();
  await button("Cursor").waitFor();
  page.setDefaultTimeout(4000);
  let count = 0;
  for (const group of TOOL_GROUPS) {
    for (const tool of group.tools) {
      await page.keyboard.press("Escape");
      if (group.tools.length > 1) {
        await page.getByLabel(`More ${group.label.toLowerCase()} tools`, { exact: true }).first().click();
        await page.getByRole("button", { name: tool.label, exact: true }).first().click();
      } else await button(tool.label).click();
      const clicks = single.has(tool.id) ? 1 : triple.has(tool.id) ? 3 : 2;
      if (tool.id === "brush") {
        await page.mouse.move(320, 260);
        await page.mouse.down();
        await page.mouse.move(580, 340, { steps: 20 });
        await page.mouse.up();
      } else {
        for (const [offset, y] of [[320, 260], [460, 210], [590, 315]].slice(0, clicks)) {
          // Avoid a double-click between consecutive tools with a shared start point.
          const x = offset + count * 8;
          await page.mouse.move(x, y);
          await page.mouse.click(x, y);
        }
      }
      const text = ["note", "callout"].includes(tool.id);
      if (text) {
        const input = page.getByPlaceholder("Text", { exact: true });
        await input.fill("Test note");
        await input.press("Enter");
      }
      const list = await drawings();
      const last = list.find(d => d.name === tool.overlay);
      assert.equal(list.length, ++count, `${tool.label} should add one drawing`);
      assert.ok(last, tool.overlay);
      assert.ok(last.points.length >= clicks, tool.label);
      if (["long", "short"].includes(tool.id)) assert.equal(last.points.length, 3);
      if (text) assert.equal(last.text, "Test note");
      console.log("PASS", tool.label, last.points.length);
    }
  }
  // The pencil keeps writing, stroke after stroke, until Escape.
  await page.keyboard.press("p");
  for (const y of [420, 480]) {
    await page.mouse.move(320, y);
    await page.mouse.down();
    await page.mouse.move(520, y + 30, { steps: 20 });
    await page.mouse.up();
    assert.equal((await drawings()).length, ++count);
  }
  await page.locator('button[aria-pressed="true"][title^="Pencil"]').waitFor();
  await page.keyboard.press("Escape");
  await page.locator('button[aria-pressed="true"][title^="Cursor"]').waitFor();
  console.log("PASS pencil writes several strokes");
  await button("Magnet: off").click();
  await button("Magnet: weak").click();
  await button("Magnet: strong").click();
  await button("Hide all drawings").click();
  await button("Show drawings").click();
  await button("Lock all drawings").click();
  assert.ok((await drawings()).every(d => d.lock));
  await button("Unlock all drawings").click();
  const before = await drawings();
  assert.ok(before.every(d => !d.lock));
  await page.reload();
  await button("Remove all drawings").click({ timeout: 15000 });
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  assert.deepEqual(await drawings(), []);
  await button("Undo").click();
  assert.deepEqual(await drawings(), before);
  await button("Redo").click();
  assert.deepEqual(await drawings(), []);
  assert.deepEqual(errors, []);
  console.log(`PASS ${count} drawing tools, toggles, reload, clear, undo and redo`);
} finally {
  await browser.close();
}
