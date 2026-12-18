import "server-only";
import type { OptionQuote } from "@/core/types";
import { cached } from "@/server/db";
import { finalizeQuote, getJson, mapLimit, num, pos, type VenueChain } from "./common";

// Binance European options (eapi), plain REST. USDT-settled, quoted in USDT.
const BASE = "https://eapi.binance.com/eapi/v1";

interface SymbolInfo {
  symbol: string;
  side: "CALL" | "PUT";
  strikePrice: string;
  underlying: string;
  expiryDate: number;
  unit: number;
}

async function exchangeInfo() {
  return cached("opt:binance:exchangeInfo", 30 * 60_000, async () => {
    const j = await getJson<{ optionSymbols: SymbolInfo[] }>(`${BASE}/exchangeInfo`);
    return j.optionSymbols.map((s) => ({
      symbol: s.symbol,
      side: s.side,
      strikePrice: s.strikePrice,
      underlying: s.underlying,
      expiryDate: s.expiryDate,
      unit: s.unit,
    }));
  });
}

let allCache: { at: number; p: Promise<[any[], any[]]> } | null = null;
/** mark + ticker cover every underlying; share one fetch across bases. */
function marksAndTickers() {
  if (!allCache || Date.now() - allCache.at > 5000) {
    const p = Promise.all([getJson<any[]>(`${BASE}/mark`), getJson<any[]>(`${BASE}/ticker`)]);
    allCache = { at: Date.now(), p };
    p.catch(() => (allCache = null));
  }
  return allCache.p;
}

const yymmdd = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
};

export async function binanceChain(base: string): Promise<VenueChain> {
  const now = Date.now();
  const info = (await exchangeInfo()).filter((s) => s.underlying === `${base}USDT`);
  if (!info.length) return { quotes: [] };
  const expiries = [...new Set(info.map((s) => s.expiryDate))];
  const [[marks, tickers], oiLists, idx] = await Promise.all([
    marksAndTickers(),
    mapLimit(expiries, 4, (e) =>
      getJson<any[]>(`${BASE}/openInterest?underlyingAsset=${base}&expiration=${yymmdd(e)}`).catch(() => [] as any[]),
    ),
    getJson<{ indexPrice: string }>(`${BASE}/index?underlying=${base}USDT`).catch(() => null),
  ]);
  const mark = new Map(marks.map((m) => [m.symbol, m]));
  const tick = new Map(tickers.map((t) => [t.symbol, t]));
  const oi = new Map(oiLists.flat().map((o) => [o.symbol, num(o.sumOpenInterest) ?? 0]));
  const index = pos(idx?.indexPrice);
  const quotes: OptionQuote[] = [];
  for (const s of info) {
    const m = mark.get(s.symbol);
    if (!m) continue;
    const t = tick.get(s.symbol);
    const F = index ?? pos(t?.exercisePrice) ?? 0;
    // XRP/DOGE contracts are 100/1000 coins: quote everything per 1 coin.
    const u = s.unit || 1;
    const per = (v: number | undefined) => (v !== undefined ? v / u : undefined);
    const q = finalizeQuote(
      {
        instrumentId: `binance:option:${s.symbol}`,
        venue: "binance",
        base,
        // Binance's expiryDate is already 08:00 UTC.
        expiry: s.expiryDate,
        strike: Number(s.strikePrice),
        optionType: s.side === "CALL" ? "call" : "put",
        bid: per(pos(t?.bidPrice)),
        ask: per(pos(t?.askPrice)),
        mark: (num(m.markPrice) ?? 0) / u,
        last: per(pos(t?.lastPrice)),
        bidIv: pos(m.bidIV),
        askIv: pos(m.askIV),
        markIv: num(m.markIV) ?? 0,
        // Venue greeks are per contract; for multi-coin contracts recompute per coin.
        greeks:
          u === 1
            ? { delta: num(m.delta) ?? NaN, gamma: num(m.gamma) ?? NaN, vega: num(m.vega) ?? 0, theta: num(m.theta) ?? 0 }
            : (undefined as never),
        openInterest: (oi.get(s.symbol) ?? 0) * u,
        volume24h: (num(t?.volume) ?? 0) * u,
        underlyingPrice: F,
        timestamp: now,
      },
      now,
    );
    if (q) quotes.push(q);
  }
  return { quotes, index };
}

export async function binanceBases() {
  const info = await exchangeInfo();
  return [...new Set(info.map((s) => s.underlying.replace(/USDT$/, "")))];
}
