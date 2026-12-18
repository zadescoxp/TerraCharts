// The terminal on phones: one window at a time, everything reachable by thumb.
import assert from "node:assert/strict";
import { chromium, devices } from "playwright-core";

const URL = `${process.env.TERRA_URL ?? "http://127.0.0.1:3300"}/terminal`;
const SHOTS = process.env.SHOTS; // folder for screenshots, if wanted
const iphone = { ...devices["iPhone 13"], defaultBrowserType: undefined };
const sizes = [["small", 360, 640], ["iphone", 390, 664], ["large", 430, 780], ["sideways", 844, 390]];
const browser = await chromium.launch({ channel: "chrome", headless: true });

/** Buttons and fields that cannot be reached: past the screen's edge with nothing to scroll. */
const unreachable = (page, root) => page.evaluate((root) => [...document.querySelectorAll(`${root} :is(button, input, select, a)`)].filter((e) => {
  const r = e.getBoundingClientRect();
  if (!r.width || (r.left >= -1 && r.right <= innerWidth + 1)) return false;
  for (let a = e.parentElement; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX) && a.scrollWidth > a.clientWidth) return false;
  return true;
}).map((e) => e.getAttribute("aria-label") ?? e.textContent), root);

/** One- and two-finger gestures on the chart, and the pencil. */
async function touch() {
  const ctx = await browser.newContext(iphone);
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.getByRole("status", { name: "Loading TerraCharts" }).waitFor({ state: "detached" });
  await page.locator(".logo-loader").first().waitFor({ state: "detached" });
  await page.locator("canvas").first().waitFor();
  const cdp = await ctx.newCDPSession(page);
  const box = await page.locator("canvas").first().boundingBox();
  const y = box.y + box.height / 2;
  const move = async (from, to) => {
    const at = (k) => from.map((x, id) => ({ x: x + (to[id] - x) * k, y: y + id * 2 + k * 12, id }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let k = 1; k <= 12; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(k / 12) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const clip = { x: box.x, y: box.y + 60, width: box.width - 70, height: box.height - 70 };
  const look = async () => (await page.screenshot({ clip })).toString("base64");
  const changed = async (what, before) => {
    for (let i = 0; i < 40; i++) {
      if (Math.abs((await look()).length - before.length) > before.length * 0.01) return;
      await page.waitForTimeout(100);
    }
    assert.fail(`${what} does nothing`);
  };
  let before = await look();
  await move([120], [280]);
  await changed("dragging the chart", before);
  before = await look();
  await move([150, 190], [60, 290]);
  await changed("pinching the chart", before);
  await page.getByRole("button", { name: "Drawing tools" }).tap();
  await page.getByRole("button", { name: /^Pencil/ }).first().tap();
  await move([110], [250]);
  await page.waitForFunction(() => Object.entries(localStorage).some(([k, v]) => /draw/i.test(k) && v.includes('"brush"')), null, { timeout: 8000 })
    .catch(() => assert.fail("the pencil does not draw"));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/touch.png` });
  await ctx.close();
  console.log("drag, pinch and pencil work by touch");
}

async function phone(name, width, height) {
  const ctx = await browser.newContext({ ...iphone, viewport: { width, height }, screen: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (what) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}-${what}.png` });
  const tab = (t) => page.getByRole("navigation", { name: "Windows" }).getByRole("button", { name: t, exact: true });
  const fits = async (what, root = "body") => assert.deepEqual(await unreachable(page, root), [], `${name}: ${what}`);
  try {
    await page.goto(URL);
    await page.getByRole("status", { name: "Loading TerraCharts" }).waitFor({ state: "detached" });
    await page.locator(".logo-loader").first().waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    assert.equal(await page.locator(".dv-groupview").count(), 1, "one window on screen");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways page scroll");
    await fits("chart");
    await shot("chart");

    // Picking a market shows its chart.
    await tab("Markets").tap();
    await page.getByText("ETH", { exact: true }).first().waitFor();
    await fits("markets");
    await shot("markets");
    await page.getByText("ETH", { exact: true }).first().tap();
    await page.getByRole("button", { name: /ETH-PERP/ }).waitFor();
    assert.equal(await tab("Chart").getAttribute("aria-current"), "page");
    const canvas = await page.locator("canvas").first().boundingBox();
    assert(canvas && canvas.width > width * 0.7 && canvas.height > 80, "the chart fills the window");

    // Menus rise from the bottom, inside the screen.
    await page.getByRole("button", { name: "All resolutions" }).tap();
    const menu = await page.getByRole("button", { name: "4 hours" }).boundingBox();
    assert(menu.height >= 40 && menu.x >= 0 && menu.x + menu.width <= width, "large menu rows");
    await shot("menu");
    await page.getByRole("button", { name: "4 hours" }).tap();
    await page.getByRole("button", { name: "4 hours" }).waitFor({ state: "detached" });

    await page.getByRole("button", { name: "Drawing tools" }).tap();
    await shot("drawing");
    await page.getByRole("button", { name: "Hide drawing tools" }).tap();

    await page.getByRole("button", { name: "Search markets" }).tap();
    await page.locator("[cmdk-item]").first().waitFor();
    assert.equal(await page.locator("[cmdk-input]").evaluate((e) => getComputedStyle(e).fontSize), "16px", "Safari does not zoom in");
    await fits("search", "[cmdk-root]");
    await shot("search");
    await page.locator("[cmdk-input]").fill("sol");
    await page.locator("[cmdk-item]").first().tap();
    await page.getByRole("button", { name: /SOL-PERP/ }).waitFor();

    await page.getByRole("button", { name: "Alerts", exact: true }).tap();
    await fits("alerts");
    await shot("alerts");
    await page.getByRole("button", { name: "Alerts", exact: true }).tap();
    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    await page.getByRole("dialog").waitFor();
    await fits("settings");
    await shot("settings");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().tap();

    await tab("Options").tap();
    await page.locator("td.cursor-pointer").first().waitFor();
    await fits("options");
    await shot("options");
    await tab("More").tap();
    await fits("more");
    await shot("more");
    await page.getByRole("dialog", { name: "Windows" }).getByRole("button", { name: "Funding", exact: false }).first().tap();
    await page.getByText("This window needs a free account.").or(page.getByRole("dialog")).first().waitFor();

    // Phones never touch the layout of a wider screen.
    await page.waitForFunction(() => localStorage.getItem("terra.layout.phone.v1"));
    assert.equal(await page.evaluate(() => localStorage.getItem("terra.layout.v1")), null);
    assert.deepEqual(errors, []);
    console.log(name, "ok");
  } catch (e) {
    await shot("failed");
    throw new Error(`${name}: ${e.message}`);
  } finally {
    await ctx.close();
  }
}

/** A wide window made narrow, then wide again, gets its layout back. */
async function crossing() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const groups = (n) => page.waitForFunction((n) => document.querySelectorAll(".dv-groupview").length === n, n);
  await page.goto(URL);
  await groups(3);
  await page.waitForFunction(() => localStorage.getItem("terra.layout.v1"));
  const wide = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("terra.layout.v1")).layout.panels));
  const before = await wide();
  await page.setViewportSize({ width: 390, height: 700 });
  await groups(1);
  await page.getByRole("navigation", { name: "Windows" }).getByRole("button", { name: "Markets" }).click();
  await page.waitForFunction(() => localStorage.getItem("terra.layout.phone.v1"));
  assert.deepEqual(await wide(), before);
  await page.setViewportSize({ width: 1280, height: 800 });
  await groups(3);
  assert.deepEqual(await wide(), before);
  // A layout made on a wide screen opens as tabs on a phone.
  await page.evaluate(() => localStorage.setItem("terra.layout.phone.v1", localStorage.getItem("terra.layout.v1")));
  await page.setViewportSize({ width: 390, height: 700 });
  await groups(1);
  assert.equal(await page.getByRole("navigation", { name: "Windows" }).getByRole("button").count(), 4);
  await page.close();
  console.log("wide and phone layouts stay apart");
}

try {
  const results = await Promise.allSettled([...sizes.map((s) => phone(...s)), crossing(), touch()]);
  const failed = results.filter((r) => r.status === "rejected");
  for (const f of failed) console.error(String(f.reason?.message ?? f.reason).slice(0, 900));
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
