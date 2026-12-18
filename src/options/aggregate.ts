import type { OptionQuote } from "@/core/types";

/** Several venues' quotes for one strike/expiry/type merged into one row. */
export interface AggQuote {
  strike: number;
  expiry: number;
  optionType: "call" | "put";
  bid?: number;
  bidVenue?: string;
  ask?: number;
  askVenue?: string;
  bidIv?: number;
  askIv?: number;
  mark: number;
  markIv: number;
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  openInterest: number;
  volume24h: number;
  underlyingPrice: number;
  quotes: OptionQuote[];
}

/**
 * Best bid / best ask across venues, OI-weighted mark, IV and greeks, summed
 * OI and volume. With one venue this is just that venue's quote.
 */
export function aggregate(qs: OptionQuote[]): AggQuote {
  let bid: number | undefined, ask: number | undefined, bidVenue: string | undefined, askVenue: string | undefined;
  let bidIv: number | undefined, askIv: number | undefined;
  let w = 0, mark = 0, iv = 0, d = 0, g = 0, v = 0, t = 0, oi = 0, vol = 0, F = 0;
  for (const q of qs) {
    if (q.bid !== undefined && q.bid > 0 && (bid === undefined || q.bid > bid)) [bid, bidVenue, bidIv] = [q.bid, q.venue, q.bidIv];
    if (q.ask !== undefined && q.ask > 0 && (ask === undefined || q.ask < ask)) [ask, askVenue, askIv] = [q.ask, q.venue, q.askIv];
    const wt = 1 + q.openInterest;
    w += wt;
    mark += q.mark * wt;
    iv += q.markIv * wt;
    d += q.greeks.delta * wt;
    g += q.greeks.gamma * wt;
    v += q.greeks.vega * wt;
    t += q.greeks.theta * wt;
    F += q.underlyingPrice * wt;
    oi += q.openInterest;
    vol += q.volume24h ?? 0;
  }
  const q0 = qs[0];
  return {
    strike: q0.strike,
    expiry: q0.expiry,
    optionType: q0.optionType,
    bid, bidVenue, ask, askVenue, bidIv, askIv,
    mark: mark / w,
    markIv: iv / w,
    delta: d / w,
    gamma: g / w,
    vega: v / w,
    theta: t / w,
    openInterest: oi,
    volume24h: vol,
    underlyingPrice: F / w,
    quotes: qs,
  };
}

export interface ChainRow {
  strike: number;
  call?: AggQuote;
  put?: AggQuote;
}

/** Calls | strike | puts rows for one expiry, strikes ascending. */
export function chainRows(quotes: OptionQuote[], expiry: number): ChainRow[] {
  const by = new Map<number, { c: OptionQuote[]; p: OptionQuote[] }>();
  for (const q of quotes) {
    if (q.expiry !== expiry) continue;
    const r = by.get(q.strike) ?? { c: [], p: [] };
    (q.optionType === "call" ? r.c : r.p).push(q);
    by.set(q.strike, r);
  }
  return [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([strike, r]) => ({ strike, call: r.c.length ? aggregate(r.c) : undefined, put: r.p.length ? aggregate(r.p) : undefined }));
}
