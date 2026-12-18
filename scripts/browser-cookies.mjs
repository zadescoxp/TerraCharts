// Analytics loads nothing before a yes, and a no deletes its cookies. Also the legal pages.
// Google is replaced by a stand-in. Needs a build with an analytics ID; starts its own app.
//   NEXT_PUBLIC_GA_ID=G-TEST npm run build && node scripts/browser-cookies.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const url = "http://localhost:3396";
const data = fs.mkdtempSync(path.join(os.tmpdir(), "terra-cookies-"));
const kinde = Object.fromEntries(["ISSUER_URL", "CLIENT_ID", "CLIENT_SECRET", "SITE_URL", "POST_LOGIN_REDIRECT_URL", "POST_LOGOUT_REDIRECT_URL"].map((k) => [`KINDE_${k}`, ""]));
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3396"], {
  env: { ...process.env, ...kinde, TERRACHARTS_DATA_DIR: data, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: url },
  stdio: "ignore",
});
const browser = await chromium.launch({ channel: "chrome", headless: true });

async function open(options = {}, gpc = false) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  if (gpc) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
  const google = [];
  await context.route(/google/, (r) => {
    google.push(r.request().url());
    return r.fulfill({ contentType: "text/javascript", body: 'document.cookie = "_ga=GA1.1.1.1; path=/"; document.cookie = "_ga_TEST=1; path=/";' });
  });
  const page = await context.newPage();
  const ga = async () => (await context.cookies()).filter((c) => c.name.startsWith("_ga")).length;
  return { context, page, google, ga, notice: page.getByRole("region", { name: "Cookies" }) };
}
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });

try {
  for (const end = Date.now() + 30_000; !(await fetch(`${url}/api/health`).catch(() => null))?.ok; ) {
    assert(Date.now() < end, "the app starts");
    await new Promise((r) => setTimeout(r, 200));
  }

  const a = await open();
  await a.page.goto(url);
  await a.notice.waitFor();
  await a.page.waitForLoadState("load");
  await shot(a.page, "notice");
  assert.deepEqual(a.google, []);
  await a.notice.getByRole("button", { name: "Decline" }).click();
  await a.page.reload();
  await a.page.getByRole("button", { name: "Cookie settings" }).waitFor();
  await a.page.waitForLoadState("load");
  assert.equal(await a.notice.count(), 0);
  assert.deepEqual(a.google, []);
  console.log("PASS nothing is loaded before a choice, or after Decline");

  await a.page.getByRole("button", { name: "Cookie settings" }).click();
  await a.notice.getByRole("button", { name: "Allow" }).click();
  await a.page.waitForFunction(() => document.cookie.includes("_ga_TEST"));
  assert(a.google.some((u) => u.includes("/gtag/js?id=G-TEST")));
  await a.page.getByRole("button", { name: "Cookie settings" }).click();
  await a.notice.getByRole("button", { name: "Decline" }).click();
  assert.equal(await a.ga(), 0);
  assert.equal(await a.page.evaluate(() => window["ga-disable-G-TEST"]), true);
  console.log("PASS Allow starts analytics, and Decline stops it and deletes its cookies");

  for (const [name, heading] of [["privacy", "Privacy policy"], ["terms", "Terms of service"]]) {
    await a.page.goto(url);
    await a.page.getByRole("contentinfo").getByRole("link", { name: new RegExp(`^${name}$`, "i") }).click();
    await a.page.getByRole("heading", { level: 1, name: heading }).waitFor();
    assert(await a.page.evaluate(() => document.documentElement.scrollHeight > innerHeight * 2 && getComputedStyle(document.body).overflowY !== "hidden"), "the page scrolls");
    await shot(a.page, name);
  }
  console.log("PASS the privacy policy and terms are linked");

  const t = await open();
  await t.page.goto(`${url}/terminal`);
  await t.notice.getByRole("button", { name: "Decline" }).click({ timeout: 30_000 });
  await t.page.locator(".splash").waitFor({ state: "detached" });
  await t.page.locator(".dv-groupview").first().waitFor();
  await t.page.keyboard.press("?");
  await t.page.getByRole("button", { name: "General" }).click();
  const toggle = t.page.getByRole("switch", { name: "Analytics cookies" });
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await shot(t.page, "settings");
  await toggle.click();
  await t.page.waitForFunction(() => document.cookie.includes("_ga_TEST"));
  await toggle.click();
  assert.equal(await t.ga(), 0);
  console.log("PASS the choice can be changed in the terminal");

  const g = await open({}, true);
  await g.page.goto(url);
  await g.page.getByRole("button", { name: "Cookie settings" }).waitFor();
  await g.page.waitForLoadState("load");
  assert.equal(await g.notice.count(), 0);
  assert.deepEqual(g.google, []);
  console.log("PASS Global Privacy Control counts as a no");

  for (const [name, where] of [["phone-landing", "/"], ["phone-terminal", "/terminal"], ["phone-privacy", "/privacy"]]) {
    const p = await open({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
    await p.page.goto(url + where);
    await p.notice.waitFor();
    if (where === "/terminal") await p.page.locator(".splash").waitFor({ state: "detached" });
    await shot(p.page, name);
    assert.equal(await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${where} fits`);
    await p.notice.getByRole("button", { name: "Decline" }).click();
    await p.context.close();
  }
  console.log("PASS the question fits on phones");
} finally {
  await browser.close();
  app.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
