import "server-only";
import type { OptionQuote } from "@/core/types";
import { deribitGet } from "@/server/venues/deribit";
import { finalizeQuote, num, parseDmy, pos, type VenueChain } from "./common";

/**
 * Deribit: inverse (coin-settled) options on BTC/ETH, USDC-settled linear
 * options on BTC, ETH, SOL, XRP, AVAX, TRX, HYPE ... Book summary has prices
 * and mark IV but no greeks, so `finalizeQuote` computes them.
 *
 * Inverse prices are in coin, quoted as BS(F)/F, so USD = coin × underlying_price.
 */
const INVERSE = new Set(["BTC", "ETH"]);

interface Summary {
  instrument_name: string;
  base_currency: string;
  quote_currency: string;
  bid_price: number | null;
  ask_price: number | null;
  mark_price: number;
  last: number | null;
  mark_iv: number;
  open_interest: number;
  volume: number;
  underlying_price: number;
  estimated_delivery_price: number;
  creation_timestamp: number;
}

/** Parse "BTC-27MAR26-100000-C" or "SOL_USDC-27MAR26-1d5-P" (Deribit writes decimals as "d"). */
export function parseDeribitOption(name: string) {
  const parts = name.split("-");
  if (parts.length !== 4) return null;
  const base = parts[0].split("_")[0];
  const expiry = parseDmy(parts[1]);
  const strike = Number(parts[2].replace("d", "."));
  const optionType = parts[3] === "C" ? ("call" as const) : ("put" as const);
  if (!Number.isFinite(expiry) || !(strike > 0)) return null;
  return { base, expiry, strike, optionType, linear: parts[0].includes("_") };
}

async function summaries(currency: string) {
  return deribitGet<Summary[]>("get_book_summary_by_currency", { currency, kind: "option" });
}

function normalise(s: Summary, now: number): OptionQuote | null {
  const p = parseDeribitOption(s.instrument_name);
  if (!p) return null;
  const F = s.underlying_price;
  const k = p.linear ? 1 : F; // coin → USD
  const usd = (v: number | null | undefined) => (v != null && v > 0 ? v * k : undefined);
  return finalizeQuote(
    {
      instrumentId: `deribit:option:${s.instrument_name}`,
      venue: "deribit",
      base: p.base,
      expiry: p.expiry,
      strike: p.strike,
      optionType: p.optionType,
      bid: usd(s.bid_price),
      ask: usd(s.ask_price),
      mark: (s.mark_price ?? 0) * k,
      last: usd(s.last),
      markIv: (num(s.mark_iv) ?? 0) / 100,
      greeks: undefined as never,
      openInterest: num(s.open_interest) ?? 0,
      volume24h: num(s.volume) ?? 0,
      underlyingPrice: F,
      timestamp: now,
    },
    now,
  );
}

let usdcCache: { at: number; p: Promise<Summary[]> } | null = null;
function usdcSummaries() {
  // One USDC call serves every linear base; share it across concurrent requests.
  if (!usdcCache || Date.now() - usdcCache.at > 5000) {
    const p = summaries("USDC");
    usdcCache = { at: Date.now(), p };
    p.catch(() => (usdcCache = null));
  }
  return usdcCache.p;
}

export async function deribitChain(base: string): Promise<VenueChain> {
  const now = Date.now();
  const [inv, lin, idx] = await Promise.all([
    INVERSE.has(base) ? summaries(base) : Promise.resolve([] as Summary[]),
    usdcSummaries().then((l) => l.filter((s) => s.base_currency === base)),
    deribitGet<{ index_price: number }>("get_index_price", { index_name: `${base.toLowerCase()}_usd` }).catch(() => null),
  ]);
  const quotes: OptionQuote[] = [];
  for (const s of [...inv, ...lin]) {
    const q = normalise(s, now);
    if (q) quotes.push(q);
  }
  const index = pos(idx?.index_price) ?? pos(inv[0]?.estimated_delivery_price ?? lin[0]?.estimated_delivery_price);
  return { quotes, index };
}

export async function deribitBases() {
  const lin = await usdcSummaries();
  return [...new Set(["BTC", "ETH", ...lin.map((s) => s.base_currency)])];
}
