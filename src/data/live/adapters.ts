"use client";

import type { Candle, MarketTicker, Resolution, Venue } from "@/core/types";
import type { ParsedMessage, VenueAdapter } from "./hub";

/**
 * Per-venue wire formats for the shared live hub: endpoint URLs, how a topic
 * (klines at a resolution, or the ticker = last/24h/mark/index/funding/OI)
 * maps to subscription args, and how messages map back to topic keys.
 * Each `topic()` returns null for what the venue cannot stream.
 */

const n = (v: unknown) => {
  if (v === undefined || v === null || v === "") return undefined;
  const x = Number(v);
  return Number.isFinite(x) ? x : undefined;
};
const json = (o: unknown) => JSON.stringify(o);
/** Drop undefined fields so a partial update never blanks a known value. */
function clean(t: Partial<MarketTicker>): Partial<MarketTicker> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) if (v !== undefined && !(typeof v === "number" && !Number.isFinite(v))) o[k] = v;
  return o as Partial<MarketTicker>;
}

// ------------------------------------------------------------------ Binance
const binance: VenueAdapter = {
  // The old /stream address still accepts subscriptions but never sends market data.
  endpoints: { main: "wss://fstream.binance.com/market/stream" },
  batch: 50,
  topic(inst, type, res) {
    const s = inst.venueSymbol.toLowerCase();
    if (type === "kline") return res ? { key: `k:${inst.venueSymbol}:${res}`, endpoint: "main", args: [`${s}@kline_${res}`] } : null;
    return { key: `t:${inst.venueSymbol}`, endpoint: "main", args: [`${s}@ticker`, `${s}@markPrice@1s`] };
  },
  subscribe: (args) => [json({ method: "SUBSCRIBE", params: args, id: Date.now() % 1e9 })],
  unsubscribe: (args) => [json({ method: "UNSUBSCRIBE", params: args, id: Date.now() % 1e9 })],
  parse(m) {
    const d = m.data;
    if (!d) return [];
    if (d.e === "kline") {
      const k = d.k;
      return [{ key: `k:${d.s}:${k.i}`, kline: { time: k.t, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v, turnover: +k.q } }];
    }
    if (d.e === "24hrTicker")
      return [{ key: `t:${d.s}`, ticker: clean({ last: n(d.c), change24h: n(d.P)! / 100, volume24h: n(d.q), high24h: n(d.h), low24h: n(d.l), time: d.E }) }];
    if (d.e === "markPriceUpdate")
      return [{ key: `t:${d.s}`, ticker: clean({ mark: n(d.p), index: n(d.i), funding: n(d.r), nextFundingTime: n(d.T) || undefined, time: d.E }) }];
    return [];
  },
};

// ------------------------------------------------------------------ Bybit
const BYBIT_I: Record<Resolution, string> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120",
  "4h": "240", "6h": "360", "12h": "720", "1d": "D", "1w": "W",
};
const BYBIT_R = Object.fromEntries(Object.entries(BYBIT_I).map(([k, v]) => [v, k]));
const bybit: VenueAdapter = {
  endpoints: { linear: "wss://stream.bybit.com/v5/public/linear" },
  batch: 10,
  ping: { msg: () => json({ op: "ping" }), everyMs: 20_000 },
  topic(inst, type, res) {
    if (type === "kline") return res ? { key: `k:${inst.venueSymbol}:${res}`, endpoint: "linear", args: [`kline.${BYBIT_I[res]}.${inst.venueSymbol}`] } : null;
    return { key: `t:${inst.venueSymbol}`, endpoint: "linear", args: [`tickers.${inst.venueSymbol}`] };
  },
  subscribe: (args) => [json({ op: "subscribe", args })],
  unsubscribe: (args) => [json({ op: "unsubscribe", args })],
  parse(m) {
    const topic: string | undefined = m.topic;
    if (!topic) return [];
    if (topic.startsWith("kline.")) {
      const [, i, sym] = topic.split(".");
      return (m.data as any[]).map((k) => ({
        key: `k:${sym}:${BYBIT_R[i]}`,
        kline: { time: +k.start, open: +k.open, high: +k.high, low: +k.low, close: +k.close, volume: +k.volume, turnover: +k.turnover },
      }));
    }
    if (topic.startsWith("tickers.")) {
      const d = m.data;
      return [{
        key: `t:${d.symbol}`,
        ticker: clean({
          last: n(d.lastPrice), mark: n(d.markPrice), index: n(d.indexPrice), change24h: n(d.price24hPcnt),
          volume24h: n(d.turnover24h), high24h: n(d.highPrice24h), low24h: n(d.lowPrice24h),
          openInterest: n(d.openInterestValue), funding: n(d.fundingRate), nextFundingTime: n(d.nextFundingTime) || undefined, time: m.ts,
        }),
      }];
    }
    return [];
  },
};

// ------------------------------------------------------------------ OKX
const OKX_I: Record<Resolution, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1H", "2h": "2H",
  "4h": "4H", "6h": "6Hutc", "12h": "12Hutc", "1d": "1Dutc", "1w": "1Wutc",
};
const OKX_R = Object.fromEntries(Object.entries(OKX_I).map(([k, v]) => [v, k]));
const okx: VenueAdapter = {
  endpoints: { public: "wss://ws.okx.com:8443/ws/v5/public", business: "wss://ws.okx.com:8443/ws/v5/business" },
  batch: 20,
  ping: { msg: () => "ping", everyMs: 20_000 },
  topic(inst, type, res) {
    const instId = inst.venueSymbol;
    if (type === "kline") return res ? { key: `k:${instId}:${res}`, endpoint: "business", args: [{ channel: `candle${OKX_I[res]}`, instId }] } : null;
    const args: unknown[] = [{ channel: "tickers", instId }, { channel: "mark-price", instId }, { channel: "open-interest", instId }];
    if (inst.kind === "perp") args.push({ channel: "funding-rate", instId });
    return { key: `t:${instId}`, endpoint: "public", args };
  },
  subscribe: (args) => [json({ op: "subscribe", args })],
  unsubscribe: (args) => [json({ op: "unsubscribe", args })],
  parse(m) {
    const ch: string | undefined = m.arg?.channel;
    const d = m.data?.[0];
    if (!ch || !d) return [];
    const id = m.arg.instId;
    if (ch.startsWith("candle")) {
      const k = d;
      return [{ key: `k:${id}:${OKX_R[ch.slice(6)]}`, kline: { time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +(k[6] ?? k[5]), turnover: n(k[7]) } }];
    }
    let t: Partial<MarketTicker> = {};
    if (ch === "tickers") {
      const last = n(d.last)!;
      t = { last, change24h: n(d.open24h) ? last / n(d.open24h)! - 1 : undefined, volume24h: n(d.volCcy24h)! * last, high24h: n(d.high24h), low24h: n(d.low24h) };
    } else if (ch === "mark-price") t = { mark: n(d.markPx) };
    else if (ch === "open-interest") t = { openInterest: n(d.oiUsd) };
    else if (ch === "funding-rate") t = { funding: n(d.fundingRate), nextFundingTime: n(d.fundingTime) };
    return [{ key: `t:${id}`, ticker: clean({ ...t, time: n(d.ts) }) }];
  },
};

// ------------------------------------------------------------------ Deribit
const DERIBIT_I: Partial<Record<Resolution, string>> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120",
  "6h": "360", "12h": "720", "1d": "1D",
};
const DERIBIT_R = Object.fromEntries(Object.entries(DERIBIT_I).map(([k, v]) => [v, k]));
let rpcId = 1;
const deribit: VenueAdapter = {
  endpoints: { main: "wss://www.deribit.com/ws/api/v2" },
  batch: 50,
  ping: { msg: () => json({ jsonrpc: "2.0", id: rpcId++, method: "public/test" }), everyMs: 20_000 },
  topic(inst, type, res) {
    const s = inst.venueSymbol;
    if (type === "kline") {
      const i = res && DERIBIT_I[res];
      return i ? { key: `k:${s}:${res}`, endpoint: "main", args: [`chart.trades.${s}.${i}`] } : null;
    }
    return { key: `t:${s}`, endpoint: "main", args: [`ticker.${s}.100ms`] };
  },
  subscribe: (channels) => [json({ jsonrpc: "2.0", id: rpcId++, method: "public/subscribe", params: { channels } })],
  unsubscribe: (channels) => [json({ jsonrpc: "2.0", id: rpcId++, method: "public/unsubscribe", params: { channels } })],
  parse(m) {
    const ch: string | undefined = m.params?.channel;
    const d = m.params?.data;
    if (!ch || !d) return [];
    if (ch.startsWith("chart.trades.")) {
      const parts = ch.split(".");
      const res = DERIBIT_R[parts.at(-1)!];
      const sym = parts.slice(2, -1).join(".");
      return [{ key: `k:${sym}:${res}`, kline: { time: d.tick, open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume, turnover: d.cost } }];
    }
    if (ch.startsWith("ticker.")) {
      const sym: string = d.instrument_name;
      const linear = sym.includes("_USDC");
      const mark = n(d.mark_price);
      return [{
        key: `t:${sym}`,
        ticker: clean({
          last: n(d.last_price), mark, index: n(d.index_price),
          change24h: n(d.stats?.price_change) !== undefined ? n(d.stats.price_change)! / 100 : undefined,
          volume24h: n(d.stats?.volume_usd), high24h: n(d.stats?.high), low24h: n(d.stats?.low),
          openInterest: linear && mark ? n(d.open_interest)! * mark : n(d.open_interest),
          funding: n(d.funding_8h), time: d.timestamp,
        }),
      }];
    }
    return [];
  },
};

// ------------------------------------------------------------------ Hyperliquid
const HL_I: Partial<Record<Resolution, string>> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "2h": "2h",
  "4h": "4h", "12h": "12h", "1d": "1d", "1w": "1w",
};
const HL_R = Object.fromEntries(Object.entries(HL_I).map(([k, v]) => [v, k]));
const hyperliquid: VenueAdapter = {
  endpoints: { main: "wss://api.hyperliquid.xyz/ws" },
  batch: 1,
  ping: { msg: () => json({ method: "ping" }), everyMs: 30_000 },
  topic(inst, type, res) {
    const coin = inst.venueSymbol;
    if (type === "kline") {
      const i = res && HL_I[res];
      return i ? { key: `k:${coin}:${res}`, endpoint: "main", args: [{ type: "candle", coin, interval: i }] } : null;
    }
    return { key: `t:${coin}`, endpoint: "main", args: [{ type: "activeAssetCtx", coin }] };
  },
  subscribe: (args) => args.map((subscription) => json({ method: "subscribe", subscription })),
  unsubscribe: (args) => args.map((subscription) => json({ method: "unsubscribe", subscription })),
  parse(m) {
    if (m.channel === "candle") {
      const k = m.data;
      return [{ key: `k:${k.s}:${HL_R[k.i]}`, kline: { time: k.t, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v, turnover: +k.v * +k.c } }];
    }
    if (m.channel === "activeAssetCtx") {
      const { coin, ctx } = m.data;
      const mark = n(ctx.markPx);
      const last = n(ctx.midPx) ?? mark;
      const prev = n(ctx.prevDayPx);
      const hour = 3_600_000;
      return [{
        key: `t:${coin}`,
        ticker: clean({
          last, mark, index: n(ctx.oraclePx), change24h: prev && last ? last / prev - 1 : undefined,
          volume24h: n(ctx.dayNtlVlm), openInterest: mark ? n(ctx.openInterest)! * mark : undefined,
          funding: n(ctx.funding), fundingIntervalH: 1, nextFundingTime: Math.floor(Date.now() / hour) * hour + hour, time: Date.now(),
        }),
      }];
    }
    return [];
  },
};

// ------------------------------------------------------------------ Bitget
const BITGET_I: Partial<Record<Resolution, string>> = {
  "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1H", "4h": "4H", "6h": "6H", "12h": "12H", "1d": "1D", "1w": "1W",
};
const BITGET_R = Object.fromEntries(Object.entries(BITGET_I).map(([k, v]) => [v, k]));
const bitget: VenueAdapter = {
  endpoints: { main: "wss://ws.bitget.com/v2/ws/public" },
  batch: 20,
  ping: { msg: () => "ping", everyMs: 25_000 },
  topic(inst, type, res) {
    const instType = inst.quote === "USDC" ? "USDC-FUTURES" : "USDT-FUTURES";
    const instId = inst.venueSymbol;
    if (type === "kline") {
      const i = res && BITGET_I[res];
      return i ? { key: `k:${instId}:${res}`, endpoint: "main", args: [{ instType, channel: `candle${i}`, instId }] } : null;
    }
    return { key: `t:${instId}`, endpoint: "main", args: [{ instType, channel: "ticker", instId }] };
  },
  subscribe: (args) => [json({ op: "subscribe", args })],
  unsubscribe: (args) => [json({ op: "unsubscribe", args })],
  parse(m) {
    const ch: string | undefined = m.arg?.channel;
    if (!ch || !m.data) return [];
    const id = m.arg.instId;
    if (ch.startsWith("candle")) {
      const res = BITGET_R[ch.slice(6)];
      return (m.data as string[][]).map((k) => ({
        key: `k:${id}:${res}`,
        kline: { time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5], turnover: +k[6] } as Candle,
      }));
    }
    if (ch === "ticker") {
      const d = m.data[0];
      const last = n(d.lastPr);
      return [{
        key: `t:${id}`,
        ticker: clean({
          last, mark: n(d.markPrice), index: n(d.indexPrice), change24h: n(d.change24h), volume24h: n(d.usdtVolume ?? d.quoteVolume),
          high24h: n(d.high24h), low24h: n(d.low24h), openInterest: last ? n(d.holdingAmount)! * last : undefined,
          funding: n(d.fundingRate), nextFundingTime: n(d.nextFundingTime), time: n(d.ts),
        }),
      }];
    }
    return [];
  },
};

// ------------------------------------------------------------------ Gate
const GATE_I: Partial<Record<Resolution, string>> = {
  "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1d": "1d", "1w": "7d",
};
const GATE_R = Object.fromEntries(Object.entries(GATE_I).map(([k, v]) => [v, k]));
const gateMult = new Map<string, number>();
const gate: VenueAdapter = {
  endpoints: { usdt: "wss://fx-ws.gateio.ws/v4/ws/usdt" },
  ping: { msg: () => json({ time: Math.floor(Date.now() / 1000), channel: "futures.ping" }), everyMs: 20_000 },
  topic(inst, type, res) {
    if (inst.kind !== "perp") return null; // delivery futures use another endpoint
    const c = inst.venueSymbol;
    gateMult.set(c, inst.contractSize ?? 1);
    if (type === "kline") {
      const i = res && GATE_I[res];
      return i ? { key: `k:${c}:${res}`, endpoint: "usdt", args: [{ channel: "futures.candlesticks", payload: [i, c] }] } : null;
    }
    return { key: `t:${c}`, endpoint: "usdt", args: [{ channel: "futures.tickers", payload: [c] }] };
  },
  subscribe: (args) => (args as any[]).map((a) => json({ time: Math.floor(Date.now() / 1000), channel: a.channel, event: "subscribe", payload: a.payload })),
  unsubscribe: (args) => (args as any[]).map((a) => json({ time: Math.floor(Date.now() / 1000), channel: a.channel, event: "unsubscribe", payload: a.payload })),
  parse(m) {
    if (m.event !== "update" || !Array.isArray(m.result)) return [];
    const out: ParsedMessage[] = [];
    if (m.channel === "futures.candlesticks") {
      for (const k of m.result) {
        const name: string = k.n; // "1h_BTC_USDT"
        const i = name.indexOf("_");
        const c = name.slice(i + 1);
        out.push({
          key: `k:${c}:${GATE_R[name.slice(0, i)]}`,
          kline: { time: k.t * 1000, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v * (gateMult.get(c) ?? 1), turnover: n(k.sum) },
        });
      }
    } else if (m.channel === "futures.tickers") {
      for (const d of m.result) {
        const last = n(d.last);
        const mult = n(d.quanto_multiplier) ?? gateMult.get(d.contract) ?? 1;
        out.push({
          key: `t:${d.contract}`,
          ticker: clean({
            last, mark: n(d.mark_price), index: n(d.index_price), change24h: n(d.change_percentage)! / 100,
            volume24h: n(d.volume_24h_quote ?? d.volume_24h_settle), high24h: n(d.high_24h), low24h: n(d.low_24h),
            openInterest: last ? n(d.total_size)! * mult * last : undefined, funding: n(d.funding_rate), time: Date.now(),
          }),
        });
      }
    }
    return out;
  },
};

export const ADAPTERS: Partial<Record<Venue, VenueAdapter>> = { binance, bybit, okx, deribit, hyperliquid, bitget, gate };
