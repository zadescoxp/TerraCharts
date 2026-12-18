// Options flow: both venues, filters, paging back and a failed venue. Uses live feeds in a disposable context.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const url = process.env.TERRA_URL ?? "http://127.0.0.1:3300";
const browser = await chromium.launch({ channel: "chrome", headless: true });

let current;
async function openFlow(setup) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.addInitScript(() => localStorage.setItem("terra.dev.gates", "off"));
  const page = await context.newPage();
  current = page;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await setup?.(page);
  await page.goto(`${url}/terminal`);
  await page.locator("td.cursor-pointer").first().waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Window", exact: true }).click();
  await page.getByRole("button", { name: "Options Flow", exact: true }).click();
  const size = page.locator('select[title="Minimum premium (USD)"]');
  await size.selectOption("0");
  const rows = page.locator("table", { has: page.locator('th:text-is("Premium")') }).locator("tbody tr");
  return { page, errors, size, rows, venue: (name) => rows.filter({ hasText: name }) };
}

try {
  {
    const { page, errors, size, rows, venue } = await openFlow();
    await venue("Deribit").first().waitFor({ timeout: 60_000 });
    await venue("Bybit").first().waitFor({ timeout: 60_000 });
    const flowChip = page.locator('button[title*="Alt-click to show only this venue"]');
    await flowChip.filter({ hasText: "Deribit" }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll("tbody tr")].some((r) => /Deribit/.test(r.textContent) && /Buy|Sell/.test(r.textContent)));
    assert.ok(await venue("Bybit").count());
    await flowChip.filter({ hasText: "Deribit" }).click();
    const filtered = ["deribit", "bybit"].map((v) => page.waitForResponse((r) => r.url().includes(`venue=${v}`) && r.url().includes("minPremium=50000"), { timeout: 60_000 }));
    await size.selectOption("50000");
    await Promise.all(filtered);
    // The old table stays up until the new prints render.
    const premiums = () => [...document.querySelectorAll("tbody tr")].filter((r) => /Deribit|Bybit/.test(r.textContent) && /Buy|Sell/.test(r.textContent)).map((r) => r.children[6].textContent);
    await page.waitForFunction(`(() => { const p = (${premiums})(); return p.length > 0 && p.every((x) => /[KMB]$/.test(x) && (!x.endsWith("K") || parseFloat(x.slice(1)) >= 50)); })()`, null, { timeout: 60_000 });
    const before = await rows.count();
    // Bybit answers from our own store, Deribit can take several seconds.
    const older = page.waitForResponse((r) => r.url().includes("kind=trades") && r.url().includes("venue=deribit") && r.url().includes("end="), { timeout: 60_000 });
    await page.getByRole("button", { name: "Load previous 24h" }).click();
    await page.waitForFunction((n) => [...document.querySelectorAll("tbody tr")].filter((r) => /Deribit|Bybit/.test(r.textContent) && /Buy|Sell/.test(r.textContent)).length > n, before, { timeout: 60_000 });
    assert.ok((await older).ok());
    assert.deepEqual(errors, []);
    console.log("PASS flow from both venues, venue filter, size filter and paging back", before, "->", await rows.count());
    await page.screenshot({ path: process.env.TERRA_SHOT ?? undefined });
  }
  {
    const { page, errors, venue } = await openFlow((p) => p.route(/kind=trades.*venue=bybit/, (r) => r.fulfill({ status: 502, json: { error: "simulated outage" } })));
    await venue("Deribit").first().waitFor({ timeout: 60_000 });
    await page.locator('button[title*="Bybit: unavailable: simulated outage"]').waitFor();
    assert.equal(await venue("Bybit").count(), 0);
    await page.unroute(/kind=trades.*venue=bybit/);
    await venue("Bybit").first().waitFor({ timeout: 60_000 });
    assert.deepEqual(errors, []);
    console.log("PASS Deribit flow stays up when Bybit fails, and Bybit recovers by itself");
  }
} catch (e) {
  const status = await current?.evaluate(() => [...document.querySelectorAll('button[title*="Alt-click to show only"]')].map((b) => b.title)).catch(() => []);
  console.error("Venue status:", status);
  throw e;
} finally {
  await browser.close();
}
