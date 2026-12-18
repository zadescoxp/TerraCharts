// Writes the app icons and the preview image for shared links from src/shell/brand.ts.
// Run after changing the logo. Needs Google Chrome and a running server: npm run dev
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { FOLD_HEAT, FOLDS, FRONTS, HOT, SMALL_BANDS } from "../src/shell/brand.ts";

const front = FRONTS.join(""), fold = FOLDS.join("");
const icon = (box, back = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" stroke-linejoin="round"><linearGradient id="f">${FOLD_HEAT.map((c, i) => `<stop offset="${i / 2}" stop-color="${c}"/>`).join("")}</linearGradient>${back}${SMALL_BANDS.map(([r, c]) => `<path fill="${c}" stroke="${c}" stroke-width="${r * 2}" d="${fold}${front}"/>`).join("")}<path fill="url(#f)" d="${fold}"/><path fill="${HOT}" d="${front}"/></svg>\n`;
writeFileSync("app/icon.svg", icon("-5 -5 110 110"));
// Phones cut their own corners, so these are full dark tiles. Android may cut the
// maskable one down to a circle, so its logo is smaller.
const tile = (edge, size, file) => {
  const side = 100 + 2 * edge;
  return sharp(Buffer.from(icon(`${-edge} ${-edge} ${side} ${side}`, `<path fill="#05070c" d="M${-edge}${-edge}h${side}v${side}h${-side}z"/>`)), { density: 400 }).resize(size, size).png().toFile(file);
};
mkdirSync("public/icons", { recursive: true });
await Promise.all([
  tile(30, 180, "app/apple-icon.png"),
  tile(18, 192, "public/icons/192.png"),
  tile(18, 512, "public/icons/512.png"),
  tile(45, 512, "public/icons/maskable.png"),
]);

// The preview for shared links: the landing page's opening, with a real chart.
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
  const candles = page.waitForResponse((r) => r.url().includes("/api/backfill/klines") && r.ok());
  await page.goto(process.env.TERRA_URL ?? "http://localhost:3300");
  // Prices of small coins would look old within the hour, so only their heat stays.
  // The chart is brought forward, beside the words.
  await page.addStyleTag({ content: `
    nextjs-portal, .landing-open, .landing-title .landing-cta, .landing-pin > [aria-hidden] { display: none !important; }
    .landing-nav { background: none !important; border: 0 !important; backdrop-filter: none !important; padding: 34px 0 0 46px !important; }
    .landing-nav [role=img] { transform: scale(1.75); transform-origin: 0 0; }
    .landing-title { translate: 12px 62px; }
    .landing-title h1 { font-size: 88px !important; line-height: 0.98 !important; }
    .landing-title p { font-size: 28px !important; line-height: 1.35 !important; max-width: 450px !important; color: #fff !important; }
    .landing-terminal { grid: "chart watch" 500px "chain watch" 200px / 760px 300px !important; }
    .landing-terminal > :not(:first-child) { visibility: hidden; }
    .landing-terminal > :first-child .landing-window { translate: 262px -262px; scale: 1.5; }` });
  await candles;
  await page.evaluate(() => document.fonts.ready);
  // Give the chart and the heat time to settle.
  await page.evaluate(() => new Promise((done) => { let n = 0; const tick = () => (++n > 240 ? done() : requestAnimationFrame(tick)); tick(); }));
  const shot = await sharp(await page.screenshot()).resize(1200, 630).toBuffer();
  // WhatsApp ignores previews over about 300 KB.
  for (let quality = 90; quality >= 50; quality -= 4) {
    const jpg = await sharp(shot).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (jpg.length > 290_000 && quality > 50) continue;
    writeFileSync("app/opengraph-image.jpg", jpg);
    console.log(`Preview image: ${Math.round(jpg.length / 1000)} KB at quality ${quality}`);
    break;
  }
} finally {
  await browser.close();
}
writeFileSync("app/opengraph-image.alt.txt", "TerraCharts: See where the market is hot. A live Bitcoin chart over a glowing thermal map.\n");
