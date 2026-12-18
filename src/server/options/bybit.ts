import "server-only";
import { RestClientV5 } from "bybit-api";
import type { OptionQuote } from "@/core/types";
import { finalizeQuote, num, parseDmy, pos, type VenueChain } from "./common";

// Public market data via Siebly's bybit-api SDK. Bybit options are USDT/USDC
// settled, quoted in USD, and ship greeks + IV in the ticker.
const client = new RestClientV5({});

/** Candidate base coins; `bybitBases()` keeps the ones that list options. */
const CANDIDATES = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "MNT"];

/** "BTC-26MAR27-65000-C-USDT" or "BTC-26MAR27-65000-C". */
function parse(symbol: string) {
  const p = symbol.split("-");
  if (p.length < 4) return null;
  const expiry = parseDmy(p[1]);
  const strike = Number(p[2]);
  if (!Number.isFinite(expiry) || !(strike > 0)) return null;
  return { base: p[0], expiry, strike, optionType: p[3] === "C" ? ("call" as const) : ("put" as const) };
}

export async function bybitChain(base: string): Promise<VenueChain> {
  const now = Date.now();
  const r: any = await client.getTickers({ category: "option", baseCoin: base });
  if (r.retCode !== 0) throw new Error(`bybit ${r.retMsg}`);
  const list = (r.result?.list ?? []) as any[];
  const quotes: OptionQuote[] = [];
  let index: number | undefined;
  for (const t of list) {
    const p = parse(t.symbol);
    if (!p) continue;
    index ??= pos(t.indexPrice);
    const q = finalizeQuote(
      {
        instrumentId: `bybit:option:${t.symbol}`,
        venue: "bybit",
        base: p.base,
        expiry: p.expiry,
        strike: p.strike,
        optionType: p.optionType,
        bid: pos(t.bid1Price),
        ask: pos(t.ask1Price),
        mark: num(t.markPrice) ?? 0,
        last: pos(t.lastPrice),
        bidIv: pos(t.bid1Price) ? pos(t.bid1Iv) : undefined,
        askIv: pos(t.ask1Price) ? pos(t.ask1Iv) : undefined,
        markIv: num(t.markIv) ?? 0,
        greeks: {
          delta: num(t.delta) ?? NaN,
          gamma: num(t.gamma) ?? NaN,
          vega: num(t.vega) ?? 0,
          theta: num(t.theta) ?? 0,
        },
        openInterest: num(t.openInterest) ?? 0,
        volume24h: num(t.volume24h) ?? 0,
        underlyingPrice: pos(t.underlyingPrice) ?? pos(t.indexPrice) ?? 0,
        timestamp: now,
      },
      now,
    );
    if (q) quotes.push(q);
  }
  return { quotes, index };
}

export async function bybitBases() {
  const found = await Promise.all(
    CANDIDATES.map(async (b) => {
      try {
        const r: any = await client.getTickers({ category: "option", baseCoin: b });
        return r.retCode === 0 && r.result?.list?.length ? b : null;
      } catch {
        return null;
      }
    }),
  );
  return found.filter((b): b is string => !!b);
}

/** Bybit historical (realised) volatility, decimal, oldest first. */
export async function bybitHistoricalVol(base: string, period: number, startTime?: number, endTime?: number) {
  const r: any = await client.getHistoricalVolatility({
    category: "option",
    baseCoin: base,
    period: period as never,
    ...(startTime && endTime ? { startTime, endTime } : {}),
  });
  const list = (Array.isArray(r.result) ? r.result : r.result?.list ?? []) as any[];
  return list
    .map((x) => ({ time: Number(x.time), value: Number(x.value) }))
    .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
    .sort((a, b) => a.time - b.time);
}
