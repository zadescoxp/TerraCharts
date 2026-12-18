import "server-only";
import { RestClientV5 } from "bybit-api";
import type { OptionQuote } from "@/core/types";
import { db } from "@/server/db";
import { bybitFlow, parseBybitOption, persistBybitTrades } from "./bybitTrades";
import { finalizeQuote, mapLimit, num, pos, type VenueChain } from "./common";

// Public market data via Siebly's bybit-api SDK. Bybit options are USDT/USDC
// settled, quoted in USD, and ship greeks + IV in the ticker.
const client = new RestClientV5({});

/** Candidate base coins; `bybitBases()` keeps the ones that list options. */
const bybitOptionCoins = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "MNT"];

export async function bybitChain(base: string): Promise<VenueChain> {
  const now = Date.now();
  const r: any = await client.getTickers({ category: "option", baseCoin: base });
  if (r.retCode !== 0) throw new Error(`bybit ${r.retMsg}`);
  const list = (r.result?.list ?? []) as any[];
  const quotes: OptionQuote[] = [];
  let index: number | undefined;
  for (const t of list) {
    const p = parseBybitOption(t.symbol);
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
    bybitOptionCoins.map(async (b) => {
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

/** Bybit V5 returns up to 1,000 recent prints per option symbol. */
export async function bybitOptionTrades(symbol: string) {
  const r = await client.getPublicTradingHistory({
    category: "option", symbol, baseCoin: symbol.split("-")[0], limit: 1000,
  });
  if (r.retCode !== 0) throw new Error(`bybit ${r.retMsg}`);
  return r.result.list;
}

/** Save the latest base-wide prints (up to 1,000). */
async function collectBase(baseCoin: string) {
  // V5 allows an empty symbol for option base-wide queries.
  const r = await client.getPublicTradingHistory({ category: "option", symbol: "", baseCoin, limit: 1000 });
  if (r.retCode !== 0) throw new Error(`bybit ${r.retMsg}`);
  persistBybitTrades(db(), r.result.list.filter((t) => t.symbol.startsWith(baseCoin + "-")));
}

/**
 * Base-wide requests stop at 1,000 prints, but each contract returns its own
 * last 1,000. Read every traded contract once per server start to recover
 * prints from before the server ran or while it was down.
 */
async function seedBase(baseCoin: string) {
  const r: any = await client.getTickers({ category: "option", baseCoin });
  if (r.retCode !== 0) throw new Error(`bybit ${r.retMsg}`);
  const symbols = (r.result.list as any[]).filter((t) => Number(t.totalVolume) > 0).map((t) => String(t.symbol));
  let failed = 0;
  await mapLimit(symbols, 4, async (symbol) => {
    try {
      persistBybitTrades(db(), await bybitOptionTrades(symbol));
    } catch {
      failed++;
    }
  });
  if (failed) console.warn(`[bybit-history] ${baseCoin}: ${failed}/${symbols.length} contracts could not be backfilled`);
}

const refreshes = new Map<string, { at: number; done: Promise<void> }>();

/** Flow for a base: top up from the venue (shared, at most every 5 s), then read saved prints. */
export async function bybitTrades(base: string, end: number, since: number, limit: number, minPremium: number) {
  let failure: Error | undefined;
  if (end >= Date.now() - 60_000 && (bybitOptionCoins as readonly string[]).includes(base)) {
    let r = refreshes.get(base);
    if (!r || Date.now() - r.at > 5000) {
      r = { at: Date.now(), done: collectBase(base) };
      refreshes.set(base, r);
    }
    await r.done.catch((e) => (failure = e as Error));
  }
  const flow = bybitFlow(db(), base, end, since, limit, minPremium);
  if (failure && flow.recordedSince == null) throw failure;
  return failure ? { ...flow, source: "cache" as const } : flow;
}

declare global {
  var __terraBybitHistory: ReturnType<typeof setInterval> | undefined;
}

/** Keep collecting across idle periods. Per-symbol requests fill gaps on demand. */
export function startBybitOptionHistory() {
  if (globalThis.__terraBybitHistory) return;
  let running = false;
  let bases: string[] = [];
  let refreshAt = 0;
  const seeded = new Set<string>();
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (Date.now() >= refreshAt) {
        const active = await bybitBases();
        if (active.length) {
          bases = active;
          refreshAt = Date.now() + 3600_000;
        }
      }
      await mapLimit(bases, 2, async (baseCoin) => {
        try {
          await collectBase(baseCoin);
        } catch (e) {
          console.warn(`[bybit-history] ${baseCoin}: ${(e as Error).message}`);
        }
      });
      for (const base of bases) {
        if (seeded.has(base)) continue;
        try {
          await seedBase(base);
          seeded.add(base);
        } catch (e) {
          console.warn(`[bybit-history] ${base}: ${(e as Error).message}`);
        }
      }
    } finally {
      running = false;
    }
  };
  globalThis.__terraBybitHistory = setInterval(tick, 120_000);
  globalThis.__terraBybitHistory.unref();
  setTimeout(tick, 5000).unref();
}
