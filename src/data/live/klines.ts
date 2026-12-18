"use client";

import type { Candle, Instrument, Resolution } from "@/core/types";

/**
 * Browser-side live kline streams, one small WebSocket per subscription.
 * Returns an unsubscribe function. Reconnects with backoff.
 *
 * The markets workstream may replace this with a shared multiplexed stream;
 * keep the signature.
 */
export function subscribeKlines(
  inst: Instrument,
  res: Resolution,
  onBar: (c: Candle) => void,
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let ping: ReturnType<typeof setInterval> | undefined;

  const spec = streamSpec(inst, res);
  if (!spec) return () => {};

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(spec.url);
    ws.onopen = () => {
      retry = 0;
      if (spec.subscribe) ws!.send(JSON.stringify(spec.subscribe));
      if (spec.ping) ping = setInterval(() => ws?.readyState === 1 && ws.send(spec.ping!()), 20_000);
    };
    ws.onmessage = (ev) => {
      try {
        const bar = spec.parse(JSON.parse(ev.data as string));
        if (bar) onBar(bar);
      } catch {
        /* ignore non-JSON pings */
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (closed) return;
      setTimeout(connect, Math.min(15_000, 500 * 2 ** retry++));
    };
    ws.onerror = () => ws?.close();
  };
  connect();
  return () => {
    closed = true;
    clearInterval(ping);
    ws?.close();
  };
}

interface Spec {
  url: string;
  subscribe?: unknown;
  ping?: () => string;
  parse: (m: any) => Candle | null;
}

const BYBIT_I: Record<Resolution, string> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120",
  "4h": "240", "6h": "360", "12h": "720", "1d": "D", "1w": "W",
};
const OKX_I: Record<Resolution, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1H", "2h": "2H",
  "4h": "4H", "6h": "6Hutc", "12h": "12Hutc", "1d": "1Dutc", "1w": "1Wutc",
};
const DERIBIT_I: Record<Resolution, string> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120",
  "4h": "180", "6h": "360", "12h": "720", "1d": "1D", "1w": "1D",
};

function streamSpec(inst: Instrument, res: Resolution): Spec | null {
  switch (inst.venue) {
    case "binance":
      return {
        url: `wss://fstream.binance.com/ws/${inst.venueSymbol.toLowerCase()}@kline_${res}`,
        parse: (m) =>
          m.k
            ? { time: m.k.t, open: +m.k.o, high: +m.k.h, low: +m.k.l, close: +m.k.c, volume: +m.k.v, turnover: +m.k.q }
            : null,
      };
    case "bybit":
      return {
        url: "wss://stream.bybit.com/v5/public/linear",
        subscribe: { op: "subscribe", args: [`kline.${BYBIT_I[res]}.${inst.venueSymbol}`] },
        ping: () => JSON.stringify({ op: "ping" }),
        parse: (m) => {
          const k = m.data?.[0];
          return k && m.topic?.startsWith("kline")
            ? { time: k.start, open: +k.open, high: +k.high, low: +k.low, close: +k.close, volume: +k.volume, turnover: +k.turnover }
            : null;
        },
      };
    case "okx":
      return {
        url: "wss://ws.okx.com:8443/ws/v5/business",
        subscribe: { op: "subscribe", args: [{ channel: `candle${OKX_I[res]}`, instId: inst.venueSymbol }] },
        ping: () => "ping",
        parse: (m) => {
          const k = m.data?.[0];
          return k ? { time: +k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +(k[6] ?? k[5]) } : null;
        },
      };
    case "deribit":
      return {
        url: "wss://www.deribit.com/ws/api/v2",
        subscribe: {
          jsonrpc: "2.0", id: 1, method: "public/subscribe",
          params: { channels: [`chart.trades.${inst.venueSymbol}.${DERIBIT_I[res]}`] },
        },
        ping: () => JSON.stringify({ jsonrpc: "2.0", id: 2, method: "public/test" }),
        parse: (m) => {
          const k = m.params?.data;
          return k && k.tick ? { time: k.tick, open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume } : null;
        },
      };
    default:
      return null;
  }
}
