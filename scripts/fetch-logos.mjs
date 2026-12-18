// Collect a logo for every listed asset into public/logos/assets.
//   node scripts/fetch-logos.mjs          only assets that have none yet
//   node scripts/fetch-logos.mjs --all    fetch everything again
// Then raise CATALOG_VERSION in src/server/venues/index.ts.
// Needs the app running (TERRA_URL, default http://localhost:3300).
// Every picture is redrawn as a 64 px WebP, so nothing but pixels is kept.
import { createHash } from "node:crypto";
import fs from "node:fs";
import sharp from "sharp";

const APP = process.env.TERRA_URL ?? "http://localhost:3300";
const DIR = "public/logos/assets";
const INDEX = "src/server/venues/catalog/logos.json";
const ALL = process.argv.includes("--all");

/** The same thing under another ticker. */
const SAME = {
  "coin:BTCDOM": "coin:BTC", "coin:BTCDVOL": "coin:BTC", "coin:BVIV": "coin:BTC", "coin:ETHBTC": "coin:ETH",
  "coin:RAYDIUM": "coin:RAY", "coin:RAYSOL": "coin:RAY", "coin:SHIB1000": "coin:SHIB", "coin:SKYAI1": "coin:SKYAI",
  "coin:BASED1": "coin:BASED", "coin:HYPE2": "coin:HYPE", "coin:COIN50": "stock:COIN", "coin:KRE": "stock:KRE",
  "coin:WULF": "stock:WULF", "stock:ANTH": "stock:ANT", "stock:ANTHROPIC": "stock:ANT", "stock:OAI": "stock:OPENAI",
  "stock:HK0700": "stock:TENCENT", "stock:HK0992": "stock:LENOVO", "stock:HK1810": "stock:XIAOMI",
  "stock:BEONEHKD": "stock:BEIGENE", "stock:CSOPSK2LHKD": "stock:SKHYNIX", "stock:CSOPSS2LHKD": "stock:SAMSUNG",
  "stock:FOXCONN": "stock:HONHAI", "stock:TSMC": "stock:TSM", "stock:TWTSM": "stock:TSM", "stock:JPSONY": "stock:SONY",
  "stock:JPMUFG": "stock:MUFG", "stock:TOYOTA": "stock:TM", "stock:NOKIA": "stock:NOK", "stock:PURRDAT": "stock:PURR",
  "stock:US500": "stock:SPX500", "stock:US100": "stock:NAS100", "stock:NDX100": "stock:NAS100", "stock:HSI": "stock:HK50",
  "stock:ZIJINHKD": "stock:ZIJINMINING", "coin:PUMPFUN": "coin:PUMP", "stock:OURA": "coin:OURA", "stock:MOONSHOT": "coin:MOONSHOT",
  "other:XAU": "other:GOLD", "other:IAU": "other:GOLD", "other:XAG": "other:SILVER", "other:SLV": "other:SILVER",
  "other:XPT": "other:PLATINUM", "other:XPD": "other:PALLADIUM", "other:COPPER": "other:XCU", "other:NATGAS": "other:NG",
  "other:WTIOIL": "other:CL", "other:BZ": "other:BRENTOIL", "other:H100": "stock:H100",
  "stock:KBLAMINATES": "stock:KBHLD", "stock:KBHKD": "stock:KBHLD", "stock:GIGADEVICE": "stock:GIGADEV",
};
/** Companies listed outside the US, by their home ticker. */
const ABROAD = {
  "stock:ADVANTEST": "6857.T", "stock:LASERTEC": "6920.T", "stock:MURATA": "6981.T", "stock:SUMIELEC": "5802.T",
  "stock:TOKYOEL": "8035.T", "stock:HONHAI": "2317.TW", "stock:MEDIATEK": "2454.TW", "stock:WALSIN": "2492.TW",
  "stock:KAKAO": "035720.KS", "stock:KBFG": "105560.KS", "stock:KIA": "000270.KS", "stock:LGENERGY": "373220.KS",
  "stock:DOOSBOT": "454910.KS", "stock:DOOSENER": "034020.KS", "stock:SSBIOLOGICS": "207940.KS",
  "stock:BHARTIARTL": "BHARTIARTL.NS", "stock:HDFCBANK": "HDB", "stock:HINDUNILVR": "HINDUNILVR.NS", "stock:ICICIBANK": "IBN",
  "stock:ITC": "ITC.NS", "stock:LT": "LT.NS", "stock:SBIN": "SBIN.NS", "stock:TCS": "TCS.NS",
  "stock:HK0625": "0625.HK", "stock:HK1888": "1888.HK", "stock:SENSETIME": "0020.HK", "stock:MEITU": "1357.HK",
  "stock:HUAHONG": "1347.HK", "stock:HORIZON": "9660.HK", "stock:UBTECH": "9880.HK", "stock:NETEASE": "NTES", "stock:ASE": "ASX",
  "stock:BIREN": "6082.HK", "stock:BMNU": "BMNR", "coin:WULF": "WULF",
};
/** No listing logo anywhere: use the site's own icon. */
const SITE = {
  "stock:KIA": "kia.com", "stock:LASERTEC": "lasertec.co.jp", "stock:MEDIATEK": "mediatek.com", "stock:MEITU": "meitu.com",
  "stock:MURATA": "murata.com", "stock:SENSETIME": "sensetime.com", "stock:SUMIELEC": "sumitomoelectric.com", "stock:TCS": "tcs.com",
  "stock:TOKYOEL": "tel.com", "stock:WALSIN": "passivecomponent.com", "stock:ANDURIL": "anduril.com", "stock:KALSHI": "kalshi.com",
  "stock:POLYMARKET": "polymarket.com", "stock:ITC": "itcportal.com", "stock:SBIN": "onlinesbi.sbi", "stock:HINDUNILVR": "hul.co.in",
  "stock:ILUVATAR": "iluvatar.com", "stock:ELICE": "elice.io", "stock:OSS": "onestopsystems.com", "stock:QTUMETF": "defianceetfs.com",
};
const FLAG = {
  "other:EUR": "eu", "other:EURUSD": "eu", "other:GBP": "gb", "other:GBPUSD": "gb", "other:JPY": "jp", "other:USDJPY": "jp",
  "other:USDBRL": "br", "stock:USDBRL": "br", "stock:DXY": "us", "coin:2Y": "us", "coin:10Y": "us", "coin:30Y": "us",
};
/** The other pictures are unreadable on a dark page. */
const GATE_BEST = new Set(["coin:FARTCOIN", "coin:GOAT", "other:COPPER", "other:NATGAS"]);
/** CoinGecko ids, for coins the venues have no picture of. */
const GECKO = {
  "coin:BGB": "bitget-token", "coin:NAORIS": "naoris-protocol", "coin:DODOX": "dodo", "coin:OROCHI": "orochi-network",
  "coin:PLAYSOUT": "playsout", "coin:NEX": "nexus-4", "coin:STRN": "saturn", "coin:SPORTFUN": "sport-fun", "other:EURC": "euro-coin", "other:XAUT": "tether-gold",
};

const instruments = await fetch(`${APP}/api/instruments`).then((r) => r.json());
const index = !ALL && fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, "utf8")) : {};
fs.mkdirSync(DIR, { recursive: true });

/** One entry per logo: a coin and a stock may share a ticker. */
const assets = new Map();
for (const i of instruments) {
  const cls = i.assetClass === "crypto" ? "coin" : i.assetClass === "us-stock" ? "stock" : "other";
  const key = `${cls}:${i.base}`;
  if (!assets.has(key)) assets.set(key, { cls, base: i.base, name: i.name, has: !!i.logo && !i.logo.startsWith("/logos/assets/"), logo: i.logo, on: {} });
  (assets.get(key).on[i.venue] ??= []).push(i.venueSymbol);
}

const gecko = {};
{
  const ids = [...new Set(Object.values(GECKO))].join(",");
  const r = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}`);
  if (r.ok) for (const c of await r.json()) gecko[c.id] = c.image;
  else console.warn("CoinGecko refused:", r.status, "run again later for", Object.keys(GECKO).join(" "));
}

const enc = encodeURIComponent;
const sharesTicker = (base, on) =>
  assets.has(`coin:${base}`) || Object.values(on).flat().some((s) => s.replace(/^.*:/, "").startsWith(`${base}STOCK`));
const venueBase = (s) => s.replace(/[_-].*$/, "").replace(/USD[TC]?$/, "");
async function sources({ cls, base, on }) {
  const key = `${cls}:${base}`;
  if (FLAG[key]) return [`https://flagcdn.com/h120/${FLAG[key]}.png`];
  if (SITE[key]) return [`https://www.google.com/s2/favicons?domain=${SITE[key]}&sz=128`];
  if (gecko[GECKO[key]]) return [gecko[GECKO[key]]];
  const hl = (on.hyperliquid ?? []).map((s) => `https://app.hyperliquid.xyz/coins/${s.split(":").map(enc).join(":")}.svg`);
  const okx = `https://static.okx.com/cdn/oksupport/asset/currency/icon/${enc(base.toLowerCase())}.png`;
  const gate = (b) => `https://icon.gateimg.com/images/coin_icon/64/${enc(b.toLowerCase())}.png`;
  const binance = `https://bin.bnbstatic.com/static/assets/logos/${enc(base)}.png`;
  if (GATE_BEST.has(key)) return [gate(base)];
  const gates = (on.gate ?? []).map((s) => gate(venueBase(s)));
  const listed = `https://financialmodelingprep.com/image-stock/${ABROAD[key] ?? enc(base)}.png`;
  if (ABROAD[key]) return [...hl, listed, ...gates];
  // A coin has the same ticker, so a venue picture may be the coin's.
  if (cls === "stock" && sharesTicker(base, on)) return [...hl, listed, gate(`${base}stock`)];
  if (cls === "stock") return [...hl, ...gates, gate(base), listed];
  // Venues that list the coin first: another venue may use the ticker for a different one.
  return [...hl, ...(on.okx ? [okx] : []), ...gates, ...(on.binance ? [binance] : []), okx, gate(base), binance];
}

/** Does enough of a 64 px picture stand out from a background of this grey level? */
function visible(px, back) {
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] / 255;
    const light = (0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) * a + back * (1 - a);
    if (Math.abs(light - back) > 45) n++;
  }
  return n > 120; // 3% of the tile
}

async function picture(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (r.status === 429 || r.status >= 500) throw new Error(String(r.status));
      if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) return null;
      const raw = Buffer.from(await r.arrayBuffer());
      if (raw.length < 100 || raw.length > 4e6) return null;
      // A blank or nearly blank picture is no logo.
      const img = sharp(raw, { density: 300, limitInputPixels: 4e7 });
      const { channels } = await img.clone().stats();
      const alpha = channels[3]; // missing when the picture is opaque
      if (alpha?.max === 0 || (channels.slice(0, 3).every((c) => c.stdev < 1) && !(alpha?.stdev >= 1))) return null;
      const small = await img.resize(64, 64, { fit: url.includes("flagcdn") ? "cover" : "contain", background: "#0000" }).ensureAlpha().raw().toBuffer();
      const out = sharp(small, { raw: { width: 64, height: 64, channels: 4 } });
      if (visible(small, 13)) return await out.webp({ quality: 86 }).toBuffer();
      // Dark artwork made for a light page gets a white tile.
      return visible(small, 255) ? await out.flatten({ background: "#fff" }).webp({ quality: 86 }).toBuffer() : null;
    } catch {
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  return null;
}

const fileOf = (a) => `${a.cls}-${/^[A-Z0-9]+$/.test(a.base) ? a.base.toLowerCase() : createHash("sha1").update(a.base).digest("hex").slice(0, 10)}.webp`;
const todo = [...assets].filter(([key, a]) => !a.has && !index[key]);
const found = [];
const missing = [];
let next = 0;
await Promise.all(
  Array.from({ length: 16 }, async () => {
    while (next < todo.length) {
      const [key, a] = todo[next++];
      let got;
      for (const url of new Set(await sources(a))) if ((got = await picture(url))) { found.push({ key, a, url, data: got }); break; }
      if (!got) missing.push(key);
    }
  }),
);

// The same picture for many assets is a venue's stand-in, not a logo.
const uses = {};
const hash = (b) => createHash("sha1").update(b).digest("hex");
for (const f of found) (uses[(f.hash = hash(f.data))] ??= []).push(f.key);
for (const f of found) {
  if (uses[f.hash].length > 6) { missing.push(f.key); continue; }
  fs.writeFileSync(`${DIR}/${fileOf(f.a)}`, f.data);
  index[f.key] = fileOf(f.a);
}
// Same company: "CATLHKD" is CATL priced in Hong Kong dollars.
for (const [key, a] of assets) {
  if (index[key] || (a.has && !SAME[key])) continue;
  const other = SAME[key] ?? (/HKD$/.test(key) ? key.slice(0, -3) : "");
  const file = index[other] ?? index[SAME[other]] ?? assets.get(other)?.logo;
  if (!file) continue;
  index[key] = file;
  if (missing.includes(key)) missing.splice(missing.indexOf(key), 1);
}
fs.writeFileSync(INDEX, JSON.stringify(Object.fromEntries(Object.entries(index).sort(([a], [b]) => (a < b ? -1 : 1))), null, 0).replaceAll(',"', ',\n"') + "\n");
console.log({ assets: assets.size, had: assets.size - todo.length, found: todo.length - missing.length, missing: missing.length });
for (const keys of Object.values(uses)) if (keys.length > 2) console.log("shared:", keys.join(" "));
console.log(missing.sort().join(" "));
