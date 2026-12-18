// Writes the app icons and the preview image for shared links from src/shell/brand.ts.
// Run after changing the logo. Needs Google Chrome and a running server: npm run dev
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { FOLD_HEAT, FOLDS, FRONTS, HOT, SMALL_BANDS } from "../src/shell/brand.ts";

const front = FRONTS.join(""), fold = FOLDS.join("");
const icon = (box, back = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" stroke-linejoin="round"><linearGradient id="f">${FOLD_HEAT.map((c, i) => `<stop offset="${i / 2}" stop-color="${c}"/>`).join("")}</linearGradient>${back}${SMALL_BANDS.map(([r, c]) => `<path fill="${c}" stroke="${c}" stroke-width="${r * 2}" d="${fold}${front}"/>`).join("")}<path fill="url(#f)" d="${fold}"/><path fill="${HOT}" d="${front}"/></svg>\n`;
writeFileSync("app/icon.svg", icon("-5 -5 110 110"));
// Phones cut their own corners, so this one is a full dark tile.
await sharp(Buffer.from(icon("-30 -30 160 160", '<path fill="#05070c" d="M-30-30h160v160h-160z"/>')), { density: 300 }).resize(180, 180).png().toFile("app/apple-icon.png");

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
  await page.goto(process.env.TERRA_URL ?? "http://localhost:3300");
  // The landing page's last screen, with the name in place of the button.
  await page.addStyleTag({ content: `
    nextjs-portal, header, footer, .landing-end .landing-cta { display: none !important; }
    .landing-end { grid-template-columns: 560px 1fr !important; gap: 20px; min-height: 630px !important; padding: 0 60px 0 20px !important; }
    .landing-mark { width: 560px !important; }
    .landing-end h2 { font-size: 34px !important; letter-spacing: -0.02em !important; margin-top: 30px; }` });
  await page.evaluate(() => {
    const word = document.querySelector("header [role=img] svg:last-child").cloneNode(true);
    word.setAttribute("height", "190");
    const title = document.querySelector(".landing-end h2");
    title.textContent = "See where the market is hot";
    title.before(word);
    scrollTo(0, document.documentElement.scrollHeight);
  });
  await page.evaluate(() => document.fonts.ready);
  // Let the field draw the logo in its new place.
  await page.evaluate(() => new Promise((done) => { let n = 0; const tick = () => (++n > 30 ? done() : requestAnimationFrame(tick)); tick(); }));
  await page.screenshot({ path: "app/opengraph-image.jpg", type: "jpeg", quality: 92 });
} finally {
  await browser.close();
}
writeFileSync("app/opengraph-image.alt.txt", "The TerraCharts logo glowing like a thermal camera image\n");
