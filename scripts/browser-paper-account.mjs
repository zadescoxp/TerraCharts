// Paper trades, algos and their settings follow the account. Creates an account, so run it only against a
// throwaway database, set up as in browser-account.mjs:
//   TERRA_ACCOUNT_URL=http://127.0.0.1:3399 node scripts/browser-paper-account.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const url = process.env.TERRA_ACCOUNT_URL;
assert.ok(url, "Set TERRA_ACCOUNT_URL to a gates-on server with a throwaway database");
assert.ok(["127.0.0.1", "localhost"].includes(new URL(url).hostname), "This test creates accounts: local servers only");
const email = `test+${randomUUID()}@example.test`, password = randomUUID();
const browser = await chromium.launch({ channel: "chrome", headless: true });

async function device(create) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${url}/terminal`);
  const dialog = page.getByRole("dialog", { name: /TerraCharts/ });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (create) await dialog.getByRole("button", { name: "Create account", exact: true }).click();
  await dialog.getByPlaceholder("you@example.com").fill(email);
  await dialog.locator('input[type="password"]').fill(password);
  await dialog.locator('button[type="submit"]').click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Keep this one" }).click({ timeout: 4000 }).catch(() => {});
  return { page, errors };
}
const command = async (page, text) => {
  await page.keyboard.press("Control+k");
  await page.locator("[cmdk-input]").fill(text);
  await page.locator("[cmdk-item]").first().click();
};
const paper = (page) => page.getByRole("form", { name: "Paper order" });
const saved = (page, key) => page.waitForResponse((r) => r.request().method() === "PUT" && decodeURIComponent(r.url()).endsWith(`/prefs/${key}`) && r.ok());
const prefs = (page) => page.evaluate(() => fetch("/api/user/prefs?prefix=paper").then((r) => r.json())).then((r) => r.prefs);
async function buy(page, size) {
  await paper(page).getByLabel("Size", { exact: true }).fill(size);
  await paper(page).getByRole("button", { name: /^Buy 0/ }).click();
  await paper(page).getByText(/^Bought /).waitFor();
}
async function pickBitcoin(page) {
  await page.getByRole("button", { name: /Select market|BTC-PERP|BTCUSDT/ }).first().click();
  await page.locator("[cmdk-input]").fill("btc hyperliquid");
  await page.locator("[cmdk-item]").filter({ hasText: /Bitcoin.*hyperliquid/i }).first().click();
}

try {
  const a = await device(true);
  await pickBitcoin(a.page);
  await command(a.page, "Paper trade this market");
  await a.page.getByRole("button", { name: "Start paper trading" }).click();
  let put = saved(a.page, "paper");
  await buy(a.page, "500");
  await put;
  await command(a.page, "Build an algo");
  put = saved(a.page, "paper:algos");
  await a.page.getByRole("button", { name: "Start algo" }).click();
  await put;
  assert.equal((await prefs(a.page))["paper:algos"].value.length ?? (await prefs(a.page))["paper:algos"].value.algos.length, 1);
  console.log("PASS paper trades and algos are saved to the account");

  const b = await device(false); // a second device
  await pickBitcoin(b.page);
  await command(b.page, "Paper trade this market");
  await b.page.getByRole("tab", { name: /^Positions\s*1$/ }).waitFor();
  assert.equal(await b.page.getByRole("button", { name: "Start paper trading" }).count(), 0);
  await command(b.page, "Build an algo");
  await b.page.getByRole("tab", { name: /^Your algos/ }).click();
  await b.page.getByText("Running").first().waitFor();
  console.log("PASS a second device shows the same position and algo");

  // Both devices trade: neither loses the other's trade.
  await command(b.page, "Paper trade this market");
  put = saved(b.page, "paper");
  await buy(b.page, "300");
  await put;
  await a.page.reload();
  await a.page.locator("header button[aria-haspopup=menu]").waitFor();
  await a.page.waitForTimeout(2000); // the layout is shared too, and may still be replaced by the newer one
  await command(a.page, "Paper trade this market");
  await a.page.getByRole("tab", { name: "History", exact: true }).click();
  await a.page.getByText("Market order").nth(1).waitFor();
  console.log("PASS trades from two devices are merged");

  const mine = await a.page.evaluate(() => fetch("/api/user/data").then((r) => r.json()));
  assert.ok(mine.preferences.paper);
  await a.page.locator("header button[aria-haspopup=menu]").click();
  await a.page.getByRole("menuitem", { name: "Profile" }).click();
  const settings = a.page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "Delete…" }).click();
  await Promise.all([a.page.waitForEvent("load"), settings.getByRole("button", { name: "Delete for good" }).click()]);
  await a.page.locator("header button[aria-haspopup=menu]").waitFor();
  assert.equal((await prefs(a.page)).paper, undefined);
  assert.deepEqual([...a.errors, ...b.errors], []);
  console.log("PASS download includes paper trades, and delete removes them");
} finally {
  await browser.close();
}
