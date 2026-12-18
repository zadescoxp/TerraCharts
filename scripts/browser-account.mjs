// Sign-in limits and account-saved strategies. Creates an account, so run it only against a throwaway database:
//   npm run build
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
  await page.goto(`${url}/terminal`);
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
  const blocked = async (copy) => {
    await a.dialog.getByText(copy).waitFor();
    await a.dialog.getByRole("button", { name: "Close" }).click();
    await a.dialog.waitFor({ state: "hidden" });
  };
  await menu(a.page, "Window", "Strategy Builder");
  await blocked("Sign in to use this window.");
  await menu(a.page, "Window", "Chart"); // guests start with three windows
  await blocked("Sign in to open more windows at once.");
  await menu(a.page, "Layout", "2 × 2 charts");
  await blocked("Sign in to use grid layouts.");
  await a.page.getByTitle("Create alert (A)").click();
  await blocked("Sign in to create alerts.");
  await a.page.getByTitle("Compare symbol").click();
  await blocked("Sign in to compare symbols on one chart.");
  const chart = await a.page.locator("canvas").first().boundingBox();
  await a.page.keyboard.press("h");
  await a.page.locator('button[aria-pressed="true"][title^="Horizontal line"]').waitFor();
  await a.page.mouse.click(chart.x + 200, chart.y + 60);
  await a.page.locator('button[aria-pressed="true"][title^="Cursor"]').waitFor();
  // The pencil is put down at the limit, without interrupting.
  await a.page.keyboard.press("p");
  for (const [y, next] of [[100, "Pencil"], [140, "Cursor"]]) {
    await a.page.locator('button[aria-pressed="true"][title^="Pencil"]').waitFor();
    await a.page.mouse.move(chart.x + 200, chart.y + y);
    await a.page.mouse.down();
    await a.page.mouse.move(chart.x + 320, chart.y + y + 20, { steps: 12 });
    await a.page.mouse.up();
    await a.page.locator(`button[aria-pressed="true"][title^="${next}"]`).waitFor();
  }
  assert.equal(await a.dialog.count(), 0);
  await a.page.keyboard.press("h");
  await blocked("Sign in to draw more on this chart.");
  // A layout from before the limits: extra windows, indicators and comparisons are locked, not shown.
  await a.page.evaluate(() => localStorage.setItem("terra.dev.gates", "off")); // ignored outside development
  await a.context.addInitScript(() => {
    if (sessionStorage.getItem("old-layout")) return;
    sessionStorage.setItem("old-layout", "1");
    const key = Object.keys(localStorage).find((k) => { try { const v = JSON.parse(localStorage[k]); return (v.layout ?? v).panels && (v.layout ?? v).grid; } catch { return false; } });
    const saved = JSON.parse(localStorage[key]);
    const panels = Object.values((saved.layout ?? saved).panels);
    panels.find((p) => p.params.panelType === "chart").params.indicators = ["RSI", "MACD"].map((name) => ({ uid: `t_${name}`, name, pane: "sub" }));
    panels.find((p) => p.params.panelType === "options-chain").params.panelType = "options-gex";
    localStorage[key] = JSON.stringify(saved);
  });
  await a.page.reload();
  await a.page.getByText("This window needs a free account.").waitFor();
  await a.page.getByRole("button", { name: /^Indicators\s*1$/ }).waitFor();
  await a.page.getByRole("button", { name: "Sign in to open" }).click();
  await blocked("Sign in to use this window.");
  console.log("PASS guest limits prompt for sign-in");

  await authenticate(a.page, a.dialog, true);
  await a.page.getByText("This window needs a free account.").waitFor({ state: "detached" });
  console.log("PASS signing in unlocks the window in place");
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

  // A session check that fails must not lock out someone who is signed in.
  await a.context.route("**/api/auth/get-session*", (r) => r.abort());
  const failed = a.page.waitForEvent("requestfailed", (r) => r.url().includes("get-session"));
  await a.page.reload();
  await failed;
  await a.page.waitForTimeout(1500);
  await presets.waitFor();
  assert.equal(await a.page.getByText("This window needs a free account.").count(), 0);
  await a.context.unroute("**/api/auth/get-session*");
  await a.page.reload();
  await a.page.getByRole("button", { name: "Ada L" }).waitFor();
  assert.deepEqual(a.errors, []);
  console.log("PASS a failed session check locks nothing");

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
