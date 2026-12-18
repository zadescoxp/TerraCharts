/** Deribit instrument names and trade prints, shared by server and browser. */
import type { OptionTrade } from "./types";

const MONTHS: Record<string, number> = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
};

/** "27MAR26" / "5DEC26" → ms at 08:00 UTC (crypto option expiry time). */
export function parseDmy(code: string) {
  const m = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(code);
  if (!m) return NaN;
  return Date.UTC(2000 + Number(m[3]), MONTHS[m[2]], Number(m[1]), 8);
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

export interface DeribitTrade {
  timestamp: number;
  iv?: number;
  price: number;
  direction: "buy" | "sell";
  index_price: number;
  instrument_name: string;
  amount: number;
  trade_id: string;
  block_trade_id?: string;
}

export function normaliseDeribitTrade(t: DeribitTrade): OptionTrade | null {
  const p = parseDeribitOption(t.instrument_name);
  if (!p) return null;
  // Inverse premium is coin per contract; USDC premium is already USD.
  const unitUsd = p.linear ? t.price : t.price * t.index_price;
  return {
    instrumentId: `deribit:option:${t.instrument_name}`,
    venue: "deribit",
    base: p.base,
    strike: p.strike,
    expiry: p.expiry,
    optionType: p.optionType,
    time: t.timestamp,
    price: unitUsd,
    size: t.amount,
    side: t.direction,
    iv: t.iv != null ? t.iv / 100 : undefined,
    block: !!t.block_trade_id,
    premiumUsd: unitUsd * t.amount,
    indexPrice: t.index_price,
    tradeId: t.trade_id,
  };
}

/** Deribit currency bucket for a base: inverse BTC/ETH, everything else USDC-settled. */
export const deribitCurrency = (base: string) => (base === "BTC" || base === "ETH" ? base : "USDC");
