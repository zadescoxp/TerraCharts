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
} finally {
  await browser.close();
}
