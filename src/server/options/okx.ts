import "server-only";
import { RestClient } from "okx-api";
import type { OptionQuote } from "@/core/types";
import { finalizeQuote, num, parseYymmdd, pos, type VenueChain } from "./common";

// Public market data via Siebly's okx-api SDK. BTC/ETH use the coin-settled
// (inverse) family `${BASE}-USD`, OKX's deep book: prices are in coin, quoted
// like Deribit (BS(F)/F), so USD = coin × fwdPx. Other bases only list the
// USD-margined family `${BASE}-USD_UM`, quoted in USD. Greeks: the *BS
// variants are in USD terms, matching our units.
const client = new RestClient();

/** OKX SDK errors are plain objects; turn them into Errors with a message. */
function okxErr(e: unknown): Error {
  if (e instanceof Error) return e;
  const o = e as { msg?: string; code?: string; body?: { msg?: string } };
  return new Error(`okx ${o?.code ?? ""} ${o?.msg ?? o?.body?.msg ?? JSON.stringify(e).slice(0, 120)}`.trim());
}

/** "BTC-USD-261218-28000-C" / "SOL-USD_UM-261218-49-P" */
function parse(instId: string) {
  const p = instId.split("-");
  if (p.length !== 5) return null;
  const expiry = parseYymmdd(p[2]);
  const strike = Number(p[3]);
  if (!Number.isFinite(expiry) || !(strike > 0)) return null;
  return { base: p[0], expiry, strike, optionType: p[4] === "C" ? ("call" as const) : ("put" as const) };
}

export async function okxChain(base: string): Promise<VenueChain> {
  try {
    if (base === "BTC" || base === "ETH") return await okxFamily(base, `${base}-USD`, true);
    return await okxFamily(base, `${base}-USD_UM`, false);
  } catch (e) {
    throw okxErr(e);
  }
}

async function okxFamily(base: string, instFamily: string, inverse: boolean): Promise<VenueChain> {
  const now = Date.now();
  const [summary, marks, tickers, ois, idx] = await Promise.all([
    client.getOptionMarketData({ instFamily }) as Promise<any[]>,
    client.getMarkPrice({ instType: "OPTION", instFamily }) as Promise<any[]>,
    client.getTickers({ instType: "OPTION", instFamily } as any) as Promise<any[]>,
    client.getOpenInterest({ instType: "OPTION", instFamily }) as Promise<any[]>,
    (client.getIndexTickers({ instId: `${base}-USD` } as any) as Promise<any[]>).catch(() => []),
  ]);
  const mark = new Map(marks.map((m) => [m.instId, num(m.markPx)]));
  const tick = new Map(tickers.map((t) => [t.instId, t]));
  const oi = new Map(ois.map((o) => [o.instId, num(o.oiCcy) ?? 0]));
  const quotes: OptionQuote[] = [];
  for (const s of summary) {
    const p = parse(s.instId);
    if (!p) continue;
    const F = pos(s.fwdPx) ?? 0;
    const k = inverse ? F : 1;
    const t = tick.get(s.instId);
    const usd = (v: unknown) => {
      const n = pos(v);
      return n !== undefined ? n * k : undefined;
    };
    const q = finalizeQuote(
      {
        instrumentId: `okx:option:${s.instId}`,
        venue: "okx",
        base: p.base,
        expiry: p.expiry,
        strike: p.strike,
        optionType: p.optionType,
        bid: usd(t?.bidPx),
        ask: usd(t?.askPx),
        mark: (mark.get(s.instId) ?? 0) * k,
        last: usd(t?.last),
        bidIv: pos(t?.bidPx) ? pos(s.bidVol) : undefined,
        askIv: pos(t?.askPx) ? pos(s.askVol) : undefined,
        markIv: num(s.markVol) ?? 0,
        greeks: {
          delta: num(s.deltaBS) ?? NaN,
          gamma: num(s.gammaBS) ?? NaN,
          vega: num(s.vegaBS) ?? 0,
          theta: num(s.thetaBS) ?? 0,
        },
        openInterest: oi.get(s.instId) ?? 0,
        volume24h: num(t?.volCcy24h) ?? 0,
        underlyingPrice: F,
        timestamp: now,
      },
      now,
    );
    if (q) quotes.push(q);
  }
  return { quotes, index: pos(idx?.[0]?.idxPx) };
}

export async function okxBases() {
  const rows = (await client.getUnderlying({ instType: "OPTION" })) as any[];
  const list: string[] = Array.isArray(rows[0]) ? rows[0] : rows;
  return list.map((u) => String(u).split("-")[0]);
}
