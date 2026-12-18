import "server-only";
import { USDMClient } from "binance";
import { RestClientV5 } from "bybit-api";
import { RestClient as OkxClient } from "okx-api";
import type { MarketTicker, Venue } from "@/core/types";
import { withTimeout } from "../timeout";
import { deribitGet } from "./deribit";
import { hyperliquidTickers } from "./hyperliquid";
import { bitgetTickers } from "./bitget";
import { gateTickers } from "./gate";

/**
 * Whole-venue ticker snapshots (last, 24h change, volume, OI, funding,
 * mark/index) for the screener, market watch and funding matrix. One or two
 * bulk REST calls per venue, cached in memory a few seconds (stale on error).
 * The browser keeps the rows it shows live via `src/data/live/`.
 */

const binance = new USDMClient({});
const bybit = new RestClientV5({});
const okx = new OkxClient();

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** Binance has no bulk OI endpoint: fetch the most traded symbols, refreshed each minute. */
const bnOi = new Map<string, number>();
let bnOiAt = 0;
async function refreshBinanceOi(top: string[]) {
  if (Date.now() - bnOiAt < 60_000) return;
  bnOiAt = Date.now();
  await Promise.allSettled(
    top.map(async (symbol) => {
      const r: any = await binance.getOpenInterest({ symbol });
      bnOi.set(symbol, Number(r.openInterest));
    }),
  );
}

async function binanceTickers(): Promise<MarketTicker[]> {
  const [stats, marks] = await Promise.all([binance.get24hrChangeStatistics() as Promise<any[]>, binance.getMarkPrice() as Promise<any>]);
  const markBy = new Map<string, any>((marks as any[]).map((m) => [m.symbol, m]));
  const top = [...stats].sort((a, b) => Number(b.quoteVolume) - Number(a.quoteVolume)).slice(0, 120).map((s) => s.symbol);
  const oiP = refreshBinanceOi(top); // don't block the first answer for long
  await Promise.race([oiP, new Promise((r) => setTimeout(r, 2500))]);
  return stats.map((s): MarketTicker => {
    const m = markBy.get(s.symbol);
    const last = Number(s.lastPrice);
    const mark = num(m?.markPrice);
    const oi = bnOi.get(s.symbol);
    const kind = /_\d{6}$/.test(s.symbol) ? "future" : "perp";
    return {
      instrumentId: `binance:${kind}:${s.symbol}`,
      last,
      mark,
      index: num(m?.indexPrice),
      change24h: Number(s.priceChangePercent) / 100,
      high24h: num(s.highPrice),
      low24h: num(s.lowPrice),
      volume24h: num(s.quoteVolume),
      openInterest: oi !== undefined ? oi * (mark ?? last) : undefined,
      funding: kind === "perp" ? num(m?.lastFundingRate) : undefined,
      fundingIntervalH: 8,
      nextFundingTime: num(m?.nextFundingTime),
      time: Number(s.closeTime),
    };
  });
}

async function bybitTickers(): Promise<MarketTicker[]> {
  const r: any = await bybit.getTickers({ category: "linear" } as any);
  return (r.result.list as any[]).map((t): MarketTicker => {
    const dated = Number(t.deliveryTime) > 0;
    return {
      instrumentId: `bybit:${dated ? "future" : "perp"}:${t.symbol}`,
      last: Number(t.lastPrice),
      mark: num(t.markPrice),
      index: num(t.indexPrice),
      change24h: num(t.price24hPcnt),
      high24h: num(t.highPrice24h),
      low24h: num(t.lowPrice24h),
      volume24h: num(t.turnover24h),
      openInterest: num(t.openInterestValue),
      funding: dated ? undefined : num(t.fundingRate),
      fundingIntervalH: num(t.fundingIntervalHour) ?? 8,
      nextFundingTime: num(t.nextFundingTime) || undefined,
      time: Date.now(),
    };
  });
}

async function okxTickers(): Promise<MarketTicker[]> {
  const [swaps, futs, oiS, oiF, funding] = await Promise.all([
    okx.getTickers({ instType: "SWAP" } as any) as Promise<any[]>,
    okx.getTickers({ instType: "FUTURES" } as any) as Promise<any[]>,
    okx.getOpenInterest({ instType: "SWAP" } as any) as Promise<any[]>,
    okx.getOpenInterest({ instType: "FUTURES" } as any) as Promise<any[]>,
    (okx.getFundingRate({ instId: "ANY" } as any) as Promise<any[]>).catch(() => [] as any[]),
  ]);
  const oiBy = new Map<string, number>([...oiS, ...oiF].map((o) => [o.instId, Number(o.oiUsd)]));
  const fBy = new Map<string, any>(funding.map((f) => [f.instId, f]));
  return [...swaps, ...futs].map((t): MarketTicker => {
    const last = Number(t.last);
    const open = Number(t.sodUtc0) || Number(t.open24h);
    const f = fBy.get(t.instId);
    const interval = f ? (Number(f.nextFundingTime) - Number(f.fundingTime)) / 3_600_000 : 8;
    return {
      instrumentId: `okx:${t.instType === "SWAP" ? "perp" : "future"}:${t.instId}`,
      last,
      change24h: Number(t.open24h) ? last / Number(t.open24h) - 1 : open ? last / open - 1 : undefined,
      high24h: num(t.high24h),
      low24h: num(t.low24h),
      volume24h: Number(t.volCcy24h) * last,
      openInterest: oiBy.get(t.instId),
      funding: f ? num(f.fundingRate) : undefined,
      fundingIntervalH: interval > 0 ? interval : 8,
      nextFundingTime: f ? num(f.fundingTime) : undefined,
      time: Number(t.ts),
    };
  });
}

async function deribitTickers(): Promise<MarketTicker[]> {
  const out: MarketTicker[] = [];
  for (const currency of ["BTC", "ETH", "USDC"]) {
    const rows = await deribitGet<any[]>("get_book_summary_by_currency", { currency, kind: "future" });
    for (const s of rows) {
      const perp = String(s.instrument_name).endsWith("PERPETUAL");
      const last = Number(s.last ?? s.mark_price);
      const mark = Number(s.mark_price);
      const inverse = currency !== "USDC";
      out.push({
        instrumentId: `deribit:${perp ? "perp" : "future"}:${s.instrument_name}`,
        last,
        mark,
        index: num(s.estimated_delivery_price),
        change24h: s.price_change != null ? Number(s.price_change) / 100 : undefined,
        high24h: num(s.high),
        low24h: num(s.low),
        volume24h: num(s.volume_usd) ?? Number(s.volume) * mark,
        // Inverse contracts: OI is in USD already; linear: in base units.
        openInterest: inverse ? Number(s.open_interest) : Number(s.open_interest) * mark,
        funding: perp && s.funding_8h != null ? Number(s.funding_8h) : undefined,
        fundingIntervalH: 8,
        time: Number(s.creation_timestamp) || Date.now(),
      });
    }
  }
  return out;
}

const LOADERS: Partial<Record<Venue, () => Promise<MarketTicker[]>>> = {
  binance: binanceTickers,
  bybit: bybitTickers,
  okx: okxTickers,
  deribit: deribitTickers,
  hyperliquid: hyperliquidTickers,
  bitget: bitgetTickers,
  gate: gateTickers,
};

declare global {
  var __terraTickers: Map<Venue, { at: number; data: MarketTicker[]; pending?: Promise<MarketTicker[]>; failed?: boolean }> | undefined;
}
const cache = (globalThis.__terraTickers ??= new Map());

/** Snapshot for one venue, cached `ttl` ms, stale on error. */
export async function venueTickers(venue: Venue, ttl = 8_000): Promise<MarketTicker[]> {
  const hit = cache.get(venue);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  if (hit?.pending) return soon(hit.pending, hit.data);
  const load = LOADERS[venue];
  if (!load) return [];
  const pending = withTimeout(load(), 20_000, venue)
    .then((data) => {
      cache.set(venue, { at: Date.now(), data });
      return data;
    })
    .catch((e) => {
      console.warn(`[tickers] ${venue}:`, (e as Error).message);
      cache.set(venue, { at: hit?.at ?? 0, data: hit?.data ?? [], failed: true });
      return hit?.data ?? [];
    });
  cache.set(venue, { at: hit?.at ?? 0, data: hit?.data ?? [], pending, failed: hit?.failed });
  return soon(pending, hit?.data);
}

/** A slow venue answers with its previous rows, so it cannot delay the other six. */
function soon(pending: Promise<MarketTicker[]>, previous: MarketTicker[] | undefined) {
  if (!previous?.length) return pending;
  return Promise.race([pending, new Promise<MarketTicker[]>((r) => setTimeout(r, 2_500, previous))]);
}

/** Price feed state per venue, for /api/health. `at` is the last good snapshot (0 = none yet). */
export function tickerHealth() {
  return TICKER_VENUES.map((venue) => {
    const c = cache.get(venue);
    return { venue, at: c?.at ?? 0, ok: !c?.failed };
  });
}

export async function allTickers(venues: Venue[] = Object.keys(LOADERS) as Venue[]): Promise<MarketTicker[]> {
  const lists = await Promise.all(venues.map((v) => venueTickers(v)));
  return lists.flat().filter((t) => Number.isFinite(t.last) && t.last > 0);
}

export const TICKER_VENUES = Object.keys(LOADERS) as Venue[];
