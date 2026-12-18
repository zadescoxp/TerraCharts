// Sign-in limits and account-saved strategies. Creates an account, so run it only against a throwaway database:
//   NEXT_PUBLIC_AUTH_GATES=on npm run build
//   TERRACHARTS_DATA_DIR=$(mktemp -d) BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://127.0.0.1:3399 npx next start --port 3399
//   TERRA_ACCOUNT_URL=http://127.0.0.1:3399 node scripts/browser-account.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const url = process.env.TERRA_ACCOUNT_URL;
assert.ok(url, "Set TERRA_ACCOUNT_URL to a gates-on server with a throwaway database");
assert.ok(["127.0.0.1", "localhost"].includes(new URL(url).hostname), "This test creates accounts: local servers only");
const email = `test+${randomUUID()}@example.test`, password = randomUUID();
const browser = await chromium.launch({ channel: "chrome", headless: true });

async function open() {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.locator("td.cursor-pointer").first().waitFor({ timeout: 60_000 });
  return { context, page, errors, dialog: page.getByRole("dialog", { name: /TerraCharts/ }) };
}
const menu = async (page, name, item) => {
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: item, exact: true }).click();
};
async function authenticate(page, dialog, create) {
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (create) await dialog.getByRole("button", { name: "Create account", exact: true }).click();
  await dialog.getByPlaceholder("you@example.com").fill(email);
  await dialog.locator('input[type="password"]').fill(password);
  await dialog.locator('button[type="submit"]').click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor({ state: "hidden" });
}

try {
  const a = await open();
  // Guests start at the three-window limit.
  await menu(a.page, "Window", "Strategy Builder");
  await a.dialog.getByText("Sign in to open more windows at once.").waitFor();
  await a.page.keyboard.press("Escape");
  await a.dialog.getByRole("button", { name: "Close" }).click({ timeout: 1000 }).catch(() => {});
  await a.dialog.waitFor({ state: "hidden" });
  await menu(a.page, "Layout", "2 × 2 charts");
  await a.dialog.getByText("Sign in to use grid layouts.").waitFor();
  await a.dialog.getByRole("button", { name: "Close" }).click();
  console.log("PASS guest limits prompt for sign-in");

  await authenticate(a.page, a.dialog, true);
  await menu(a.page, "Window", "Strategy Builder");
  const presets = a.page.locator("select", { has: a.page.locator("option", { hasText: "Presets…" }) });
  await presets.selectOption("straddle");
  const save = a.page.getByRole("button", { name: "Save", exact: true });
  a.page.on("dialog", (d) => d.accept("My straddle"));
  const stored = () => a.page.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("options.strategy"));
  let put = stored();
  await save.click();
  assert.equal((await put).status(), 200);
  put = stored();
  await save.click(); // same name replaces
  assert.equal((await put).status(), 200);
  assert.deepEqual(a.errors, []);
  console.log("PASS sign-up lifts the limit and saves a strategy");

  // Profile and alerts, which the second device should pick up.
  const alertsSaved = a.page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith("/prefs/alerts"));
  await a.page.keyboard.press("Meta+k");
  await a.page.keyboard.type("Create alert");
  await a.page.keyboard.press("Enter");
  const form = a.page.getByRole("dialog", { name: "New alert" });
  await form.getByRole("button", { name: "+5%" }).click();
  await form.getByRole("button", { name: "Create alert" }).click();
  assert.equal((await alertsSaved).status(), 200);
  const settingsSaved = a.page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith("/prefs/settings"));
  await a.page.locator("header button[aria-haspopup=menu]").click();
  await a.page.getByRole("menuitem", { name: "Profile" }).click();
  const settings = (page) => page.getByRole("dialog", { name: "Settings" });
  await settings(a.page).getByText(email).waitFor();
  await settings(a.page).getByLabel("Display name").fill("Ada L");
  await settings(a.page).getByLabel("Display name").press("Enter");
  assert.equal((await settingsSaved).status(), 200);
  assert.deepEqual(a.errors, []);

  const b = await open(); // a second device
  await authenticate(b.page, b.dialog, false);
  const keep = b.page.getByRole("button", { name: "Keep this one" });
  const strategyTab = b.page.getByRole("button", { name: "Open", exact: true });
  await keep.click({ timeout: 10_000 }).catch(() => {});
  if (!(await strategyTab.count())) await menu(b.page, "Window", "Strategy Builder");
  const list = b.page.getByRole("dialog", { name: "Saved strategies" });
  await strategyTab.click();
  const item = list.getByRole("button", { name: /^My straddle/ });
  await item.waitFor();
  assert.equal(await item.count(), 1);
  assert.match(await item.innerText(), /BTC · 2 legs/);
  await item.click(); // fails if anything covers the list
  await list.waitFor({ state: "hidden" });
  await b.page.getByText("Strategy · My straddle").first().waitFor();
  await strategyTab.click();
  await list.getByRole("button", { name: "Delete My straddle" }).click();
  await list.getByText("No saved strategies yet").waitFor();
  assert.deepEqual(b.errors, []);
  const left = await b.page.evaluate(() => fetch("/api/user/prefs?prefix=options.strategy:").then((r) => r.json()));
  assert.deepEqual(left.prefs, {});
  console.log("PASS strategy opens and deletes on a second device");

  await b.page.getByRole("button", { name: "Alerts", exact: true }).click();
  await b.page.getByText(/^Price rises to /).waitFor();
  await b.page.keyboard.press("Escape");
  await b.page.getByRole("button", { name: "Ada L" }).click();
  await b.page.getByRole("menuitem", { name: "Profile" }).click();
  await settings(b.page).getByText(/1 alert$/).waitFor();
  assert.equal((await fetch(`${url}/api/user/data`)).status, 401);
  const mine = await b.page.evaluate(() => fetch("/api/user/data").then((r) => r.json()));
  assert.equal(mine.profile.email, email);
  assert.equal(mine.preferences.alerts.length, 1);
  await settings(b.page).getByRole("button", { name: "Delete…" }).click();
  await Promise.all([b.page.waitForEvent("load"), settings(b.page).getByRole("button", { name: "Delete for good" }).click()]);
  await b.page.locator("header button[aria-haspopup=menu]").waitFor();
  const after = await b.page.evaluate(() => fetch("/api/user/data").then((r) => r.json()));
  assert.equal(after.preferences.alerts, undefined);
  assert.equal(after.preferences.settings, undefined);
  assert.deepEqual(b.errors, []);
  console.log("PASS profile, alerts and settings sync, download and delete");
} finally {
  await browser.close();
}
