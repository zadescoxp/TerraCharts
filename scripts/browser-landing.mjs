// The landing page: heat that follows the cursor, the terminal coming together, live windows, and the way in.
// Needs a running server: npm run dev
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import sharp from "sharp";

const url = process.env.TERRA_URL ?? "http://127.0.0.1:3300";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });

async function open(options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.text().startsWith("[heat]") && errors.push(m.text()));
  await page.goto(url);
  return { context, page, errors };
}
/** Brightest red in an area: cold is near black, hot is yellow to red. */
const heatAt = async (page, clip) => (await sharp(await page.screenshot({ clip })).stats()).channels[0].max;
const assembled = (page) =>
  page.waitForFunction(() => {
    const all = [...document.querySelectorAll(".landing-terminal .landing-window")].filter((w) => w.offsetWidth);
    return all.length > 1 && all.every((w) => w.style.transform === "none" || w.style.transform === "");
  });

try {
  const { page, errors } = await open({ viewport: { width: 1440, height: 900 } });
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll(".landing-box")].filter((b) => +b.style.opacity > 0.9 && /%/.test(b.textContent) && /\d/.test(b.lastChild.textContent)).length === 6, undefined, { timeout: 60_000 });
  console.log("PASS six live markets are tracked");

  const spot = { x: 180, y: 590, width: 40, height: 40 };
  assert(await heatAt(page, spot) < 90, "the corner starts cold");
  await page.mouse.move(120, 610);
  for (let i = 0; i < 12; i++) await page.mouse.move(120 + i * 12, 610, { steps: 2 });
  assert(await heatAt(page, spot) > 150, "the cursor leaves heat");
  await page.mouse.move(700, 500);
  for (const end = Date.now() + 15_000; (await heatAt(page, spot)) > 90; ) assert(Date.now() < end, "the trail cools down");
  console.log("PASS the cursor leaves a trail that cools");

  await page.locator(".landing-terminal canvas").first().waitFor({ timeout: 60_000 });
  const tall = await page.evaluate(() => document.querySelector(".landing-hero").offsetHeight - innerHeight);
  await page.mouse.wheel(0, tall * 0.4);
  await page.waitForFunction(() => document.querySelector(".landing-title").style.visibility === "hidden");
  await page.mouse.wheel(0, tall * 0.5);
  await assembled(page);
  await page.keyboard.press("t"); // a drawing shortcut in the terminal
  assert.equal(await page.locator('.landing-terminal button[aria-pressed="true"][title^="Trend line"]').count(), 0);
  console.log("PASS the windows come together as the terminal");

  for (const [name, live] of [["Options", "td"], ["Options Flow", "text=/Buy|Sell/"], ["Vol Surface", "canvas"], ["Dealer Gamma", "svg"], ["Funding", "td"]]) {
    const section = page.locator(".landing-feature").filter({ has: page.getByRole("group", { name: new RegExp(`${name}, live`) }) });
    await page.locator(".landing-feature").nth(["Options", "Options Flow", "Vol Surface", "Dealer Gamma", "Funding"].indexOf(name)).scrollIntoViewIfNeeded();
    await section.locator(live).first().waitFor({ timeout: 60_000 });
  }
  console.log("PASS five feature windows show live data");

  // The wheel moves the page, also over a table that could scroll itself.
  await page.locator(".landing-feature .landing-window").first().hover();
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 300);
  await page.waitForFunction((y) => scrollY > y + 200, before);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);

  const source = "https://github.com/zadescoxp/TerraCharts";
  for (const [area, name] of [["banner", "GitHub"], ["main", "View on GitHub"], ["contentinfo", "Source code"]])
    assert.equal(await page.getByRole(area).getByRole("link", { name }).getAttribute("href"), source);
  console.log("PASS the source code is linked");

  await page.getByRole("banner").getByRole("link", { name: "Open terminal" }).click();
  await page.waitForURL("**/terminal");
  await page.locator(".dv-groupview td.cursor-pointer").first().waitFor({ timeout: 60_000 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflow), "hidden");
  assert.deepEqual(errors, []);
  console.log("PASS scrolling over windows, and opening the terminal");

  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  await phone.page.locator(".landing-terminal canvas").first().waitFor({ timeout: 60_000 });
  await phone.page.evaluate(() => scrollTo(0, innerHeight * 1.95));
  await assembled(phone.page);
  assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.deepEqual(phone.errors, []);
  console.log("PASS phone layout, with reduced motion");
} finally {
  await browser.close();
}
