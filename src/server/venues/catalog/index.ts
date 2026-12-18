import type { AssetClass, Instrument, Venue } from "@/core/types";
import LOGOS from "./logos.json";
import { COIN_LOGO_FILES, COIN_NAMES, STOCK_LISTINGS, STOCK_LOGO_FILES, type StockListing } from "./listings";

/**
 * Asset classification, names, logos, labels and search aliases for every
 * instrument, applied after each connector lists its markets (so connectors
 * stay simple and the rules live in one place).
 *
 * Priority: curated venue-symbol map (exact) → venue's own hint (HIP-3
 * category, Gate contract_type, Bitget isRwa) → base heuristics.
 */

/** (venue, venueSymbol) → listing. Exact, so a coin and a stock sharing a ticker never collide. */
const BY_VENUE_SYMBOL = new Map<string, StockListing>();
const BY_TICKER = new Map<string, StockListing>();
for (const s of STOCK_LISTINGS) {
  BY_TICKER.set(s.ticker, s);
  for (const [venue, sym] of Object.entries(s.venues)) if (sym) BY_VENUE_SYMBOL.set(`${venue}|${sym}`, s);
}

/** Tickers that are also coins: only the exact venue-symbol map may call them stocks. */
const AMBIGUOUS = new Set(Object.keys(COIN_NAMES).filter((b) => BY_TICKER.has(b)));

/** Stocks / ETFs / indices beyond the curated perp list (Deribit, HIP-3 dexes list more). */
const EXTRA_STOCKS: Record<string, string> = {
  AAPL: "Apple", MSFT: "Microsoft", NVDA: "NVIDIA", TSLA: "Tesla", AMZN: "Amazon", GOOGL: "Alphabet",
  GOOG: "Alphabet", META: "Meta", NFLX: "Netflix", AMD: "AMD", COIN: "Coinbase", MSTR: "Strategy",
  HOOD: "Robinhood", PLTR: "Palantir", INTC: "Intel", SPY: "S&P 500 ETF", QQQ: "Nasdaq 100 ETF",
  CRCL: "Circle", ORCL: "Oracle", AVGO: "Broadcom", BABA: "Alibaba", MU: "Micron", TQQQ: "ProShares UltraPro QQQ",
  SPX500: "S&P 500", US500: "S&P 500", USA500: "S&P 500", INX: "S&P 500",
  NDX: "Nasdaq 100", NAS100: "Nasdaq 100", US100: "Nasdaq 100", USTECH: "Nasdaq 100", XYZ100: "XYZ 100 index",
  DJI: "Dow Jones", US30: "Dow Jones", RUT: "Russell 2000", SMALL2000: "Russell 2000", JP225: "Nikkei 225",
  DXY: "US Dollar index", VIX: "VIX", UBER: "Uber", DIS: "Disney", JPM: "JPMorgan", V: "Visa", MA: "Mastercard",
  WMT: "Walmart", KO: "Coca-Cola", PFE: "Pfizer", XOM: "Exxon", BA: "Boeing", SHOP: "Shopify",
  SPACEX: "SpaceX", OPENAI: "OpenAI", ANTHROPIC: "Anthropic", STRIPE: "Stripe", XAI: "xAI", DATABRICKS: "Databricks",
  CRWV: "CoreWeave", SNOW: "Snowflake", RDDT: "Reddit", CRM: "Salesforce", ADBE: "Adobe", ARM: "Arm", TSM: "TSMC",
  ASML: "ASML", SMCI: "Supermicro", GME: "GameStop", AMC: "AMC", RIVN: "Rivian", LCID: "Lucid", NIO: "NIO",
};

const COMMODITIES: Record<string, string> = {
  XAU: "Gold", GOLD: "Gold", PAXG: "PAX Gold", XAUT: "Tether Gold", XAG: "Silver", SILVER: "Silver",
  XPT: "Platinum", PLATINUM: "Platinum", XPD: "Palladium", PALLADIUM: "Palladium", COPPER: "Copper", XCU: "Copper",
  WTI: "WTI crude oil", WTIOIL: "WTI crude oil", CL: "WTI crude oil", OIL: "Crude oil", USOIL: "WTI crude oil",
  BRENT: "Brent crude oil", BRENTOIL: "Brent crude oil", UKOIL: "Brent crude oil",
  NATGAS: "Natural gas", NG: "Natural gas", URANIUM: "Uranium", CORN: "Corn", WHEAT: "Wheat",
  SOYBEAN: "Soybeans", COFFEE: "Coffee", COCOA: "Cocoa", SUGAR: "Sugar",
};

const HINT_COMMODITY_NAMES: Record<string, string> = { GAS: "Natural gas" };

const FX = new Set(["EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "EURC", "EURUSD", "GBPUSD", "USDJPY", "MXN", "BRL", "KRW", "CNH"]);

/** Extra search words. Names are added automatically; these are the colloquial ones. */
const ALIASES: Record<string, string[]> = {
  GOOGL: ["google"], GOOG: ["google"], META: ["facebook"], MSTR: ["microstrategy", "saylor"],
  BTC: ["bitcoin"], ETH: ["ether", "ethereum"], XAU: ["gold"], XAUT: ["gold"], PAXG: ["gold"], GOLD: ["xau"],
  XAG: ["silver"], SILVER: ["xag"], WTI: ["oil", "crude"], WTIOIL: ["oil", "crude"], CL: ["oil", "crude"],
  BRENT: ["oil", "crude"], BRENTOIL: ["oil", "crude"], SPY: ["s&p", "sp500"], QQQ: ["nasdaq"], TSM: ["taiwan semiconductor"],
  ANT: ["claude"], OPENAI: ["chatgpt"], SPCX: ["spacex"], SPACEX: ["spcx"],
};

/** Strip multiplier prefixes: 1000PEPE, 1000000MOG, kPEPE (Hyperliquid), 1MBABYDOGE. */
export function normaliseBase(base: string): { base: string; multiplier: number } {
  let m = /^(1000+)([A-Z].*)$/.exec(base); // not 10Y, the Treasury yield
  if (m) return { base: m[2], multiplier: Number(m[1]) };
  m = /^k([A-Z]{2,})$/.exec(base);
  if (m) return { base: m[1], multiplier: 1000 };
  m = /^1M([A-Z]{2,})$/.exec(base);
  if (m) return { base: m[1], multiplier: 1_000_000 };
  return { base: base.toUpperCase(), multiplier: 1 };
}

export interface ClassHint {
  /** A venue's own category: "stocks", "commodities", "indices", "preipo", "fx", "crypto". */
  category?: string;
}

function hintClass(h?: ClassHint): AssetClass | undefined {
  const c = h?.category?.toLowerCase();
  if (!c) return undefined;
  if (c.startsWith("stock") || c === "indices" || c === "preipo" || c === "pre-ipo" || c === "equity" || c === "etf") return "us-stock";
  if (c.startsWith("commodit") || c === "metals") return "commodity";
  if (c === "fx" || c === "forex") return "fx";
  if (c === "crypto" || c === "coin") return "crypto";
  return undefined;
}

const VENUE_NAME: Record<Venue, string> = {
  binance: "Binance", bybit: "Bybit", okx: "OKX", deribit: "Deribit", hyperliquid: "Hyperliquid", bitget: "Bitget", gate: "Gate",
};
export const venueName = (v: Venue) => VENUE_NAME[v] ?? v;

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** "27MAR26" style expiry label, as futures traders read it. */
export function expiryLabel(ms: number) {
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, "0")}${MONTHS[d.getUTCMonth()]}${String(d.getUTCFullYear()).slice(2)}`;
}

/** Pictures collected by scripts/fetch-logos.mjs, keyed by kind and ticker. */
function assetLogo(cls: AssetClass, base: string): string | undefined {
  const kind = cls === "crypto" ? "coin" : cls === "us-stock" ? "stock" : "other";
  const file = (LOGOS as Record<string, string>)[`${kind}:${base}`];
  return file && (file.startsWith("/") ? file : `/logos/assets/${file}`);
}

/** Fill in assetClass, base, name, logo, aliases and a consistent label. Mutates and returns `inst`. */
export function enrich(inst: Instrument, hint?: ClassHint): Instrument {
  const listing = BY_VENUE_SYMBOL.get(`${inst.venue}|${inst.venueSymbol}`);
  const { base } = normaliseBase(inst.base);
  inst.base = listing?.ticker ?? base;

  let cls: AssetClass | undefined = listing ? "us-stock" : hintClass(hint);
  // A generic real-world-asset flag (Bitget isRwa): metals/FX first, else a stock.
  if (!listing && hint?.category === "rwa") cls = COMMODITIES[inst.base] ? "commodity" : FX.has(inst.base) ? "fx" : "us-stock";
  // Commodities named only by the venue's hint (e.g. Hyperliquid flx:GAS) still get a name below.
  if (!cls) {
    if (COMMODITIES[inst.base]) cls = "commodity";
    else if (FX.has(inst.base)) cls = "fx";
    else if (BY_TICKER.has(inst.base) && !AMBIGUOUS.has(inst.base)) cls = "us-stock";
    // Plain-ticker stock names only where the venue lists stocks that way and has no own flag.
    else if ((inst.venue === "deribit" || inst.dex) && EXTRA_STOCKS[inst.base] && !COIN_NAMES[inst.base]) cls = "us-stock";
    else if (inst.assetClass && inst.assetClass !== "crypto") cls = inst.assetClass;
    else cls = "crypto";
  }
  inst.assetClass = cls;
  // Venues add "STOCK" when a coin already has the ticker (Bybit AMDSTOCK). The class says it already.
  if (cls === "us-stock") inst.base = inst.base.replace(/(?<=.)STOCK$/, "");

  const stock = cls === "us-stock" ? (listing ?? BY_TICKER.get(inst.base)) : undefined;
  inst.name =
    (stock?.name || undefined) ??
    (cls === "us-stock" ? EXTRA_STOCKS[inst.base] : undefined) ??
    (cls === "commodity" ? (COMMODITIES[inst.base] ?? HINT_COMMODITY_NAMES[inst.base]) : undefined) ??
    (cls === "crypto" ? COIN_NAMES[inst.base] : undefined) ??
    inst.name;
  inst.logo =
    (cls === "us-stock" ? STOCK_LOGO_FILES[inst.base] : undefined) ??
    (cls === "crypto" ? COIN_LOGO_FILES[inst.base] : undefined) ??
    (inst.base === "PAXG" || inst.base === "XAUT" ? COIN_LOGO_FILES[inst.base] : undefined) ??
    assetLogo(cls, inst.base);

  const aliases = new Set<string>();
  if (inst.name) for (const w of [inst.name, ...inst.name.split(/\s+/)]) if (w.length > 2) aliases.add(w.toLowerCase());
  for (const a of ALIASES[inst.base] ?? []) aliases.add(a);
  if (stock?.kind === "pre-ipo") aliases.add("pre-ipo");
  if (cls === "us-stock") aliases.add("stock");
  if (inst.dex) aliases.add(inst.dex);
  inst.aliases = aliases.size ? [...aliases] : undefined;

  const dex = inst.dex ? ` · ${inst.dex}` : "";
  if (inst.kind === "perp") {
    inst.label = `${inst.base}-PERP${inst.linear ? "" : " (inv)"}${dex}`;
  } else if (inst.kind === "future" && inst.expiry) {
    inst.label = `${inst.base} ${expiryLabel(inst.expiry)}${inst.linear ? "" : " (inv)"}`;
  }
  return inst;
}
