/**
 * Chain-level analytics over normalised `OptionQuote`s. Pure functions shared
 * by the panels and the server snapshotter, so live numbers and stored history
 * are computed the same way.
 */
import type { OptionQuote, Venue } from "@/core/types";
import { DAY_MS, b76Delta, b76Gamma, interp, payoffAtExpiry, yearsTo } from "./math";

export const TENORS = [7, 30, 60, 90] as const;
export type Tenor = (typeof TENORS)[number];

/** Expiry → quotes, expiries ascending. */
export function groupByExpiry(quotes: OptionQuote[]) {
  const m = new Map<number, OptionQuote[]>();
  for (const q of quotes) {
    const a = m.get(q.expiry);
    if (a) a.push(q);
    else m.set(q.expiry, [q]);
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

export function expiriesOf(quotes: OptionQuote[]) {
  return [...new Set(quotes.map((q) => q.expiry))].sort((a, b) => a - b);
}

/** OI-weighted underlying / forward for a set of quotes (falls back to mean). */
export function forwardOf(quotes: OptionQuote[]) {
  let w = 0;
  let s = 0;
  for (const q of quotes) {
    if (!(q.underlyingPrice > 0)) continue;
    const wt = 1 + q.openInterest;
    s += q.underlyingPrice * wt;
    w += wt;
  }
  return w ? s / w : NaN;
}

/** Venue with the most open interest (by USD notional), used as the IV reference. */
export function primaryVenue(quotes: OptionQuote[]): Venue | undefined {
  const by = new Map<Venue, number>();
  for (const q of quotes) by.set(q.venue, (by.get(q.venue) ?? 0) + q.openInterest * q.underlyingPrice);
  let best: Venue | undefined;
  let bv = -1;
  for (const [v, n] of by) if (n > bv) [best, bv] = [v, n];
  return best;
}

export interface SmilePoint {
  strike: number;
  /** ln(K/F) */
  logMoney: number;
  iv: number;
  /** Call delta of the strike at its IV (0..1); put delta = callDelta - 1. */
  callDelta: number;
  oi: number;
}

/**
 * OTM smile for one expiry: puts below the forward, calls above. Strikes
 * quoted on several venues are averaged (OI-weighted).
 */
export function smile(expiryQuotes: OptionQuote[], F = forwardOf(expiryQuotes)): SmilePoint[] {
  if (!expiryQuotes.length || !(F > 0)) return [];
  const T = yearsTo(expiryQuotes[0].expiry);
  const by = new Map<number, { iv: number; w: number; oi: number }>();
  for (const q of expiryQuotes) {
    if (!(q.markIv > 0.01 && q.markIv < 5)) continue;
    const otm = q.optionType === "call" ? q.strike >= F : q.strike < F;
    if (!otm) continue;
    const w = 1 + q.openInterest;
    const a = by.get(q.strike) ?? { iv: 0, w: 0, oi: 0 };
    a.iv += q.markIv * w;
    a.w += w;
    a.oi += q.openInterest;
    by.set(q.strike, a);
  }
  return [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([strike, a]) => {
      const iv = a.iv / a.w;
      return { strike, logMoney: Math.log(strike / F), iv, callDelta: b76Delta("call", F, strike, T, iv), oi: a.oi };
    });
}

/** ATM IV at the forward, interpolated in log-moneyness. */
export function atmIv(pts: SmilePoint[]) {
  if (!pts.length) return NaN;
  return interp(pts.map((p) => p.logMoney), pts.map((p) => p.iv), 0);
}

/** IV at a call delta (0..1), interpolated along the smile. Put 25Δ = call 0.75. */
export function ivAtCallDelta(pts: SmilePoint[], callDelta: number) {
  // callDelta decreases with strike; sort ascending by delta for interp.
  const s = pts.filter((p) => p.callDelta > 0.01 && p.callDelta < 0.99).sort((a, b) => a.callDelta - b.callDelta);
  if (s.length < 2) return NaN;
  if (callDelta < s[0].callDelta - 0.05 || callDelta > s[s.length - 1].callDelta + 0.05) return NaN;
  return interp(s.map((p) => p.callDelta), s.map((p) => p.iv), callDelta);
}

export interface TermPoint {
  expiry: number;
  days: number;
  forward: number;
  atm: number;
  /** 25Δ risk reversal: IV(25Δ call) − IV(25Δ put). */
  rr25: number;
  /** 25Δ butterfly: ½(IV25c + IV25p) − ATM. */
  bf25: number;
  oi: number;
}

export function termStructure(quotes: OptionQuote[], now = Date.now()): TermPoint[] {
  const out: TermPoint[] = [];
  for (const [expiry, qs] of groupByExpiry(quotes)) {
    if (expiry - now < 6 * 3600_000) continue; // skip expiring today: IV is noise
    const F = forwardOf(qs);
    const pts = smile(qs, F);
    if (pts.length < 3) continue;
    const atm = atmIv(pts);
    const c25 = ivAtCallDelta(pts, 0.25);
    const p25 = ivAtCallDelta(pts, 0.75);
    out.push({
      expiry,
      days: (expiry - now) / DAY_MS,
      forward: F,
      atm,
      rr25: c25 - p25,
      bf25: 0.5 * (c25 + p25) - atm,
      oi: qs.reduce((s, q) => s + q.openInterest, 0),
    });
  }
  return out;
}

/** Constant-maturity value: ATM interpolated in total variance, skew metrics linearly. */
export function constantMaturity(term: TermPoint[], days: number) {
  const t = term.filter((p) => Number.isFinite(p.atm));
  if (!t.length) return { atm: NaN, rr25: NaN, bf25: NaN };
  if (days < t[0].days * 0.5 || days > t[t.length - 1].days * 1.5) return { atm: NaN, rr25: NaN, bf25: NaN };
  const xs = t.map((p) => p.days);
  const tv = t.map((p) => p.atm * p.atm * p.days);
  const atm = Math.sqrt(Math.max(interp(xs, tv, days), 0) / days);
  const finite = (k: "rr25" | "bf25") => t.filter((p) => Number.isFinite(p[k]));
  const rr = finite("rr25");
  const bf = finite("bf25");
  return {
    atm,
    rr25: rr.length ? interp(rr.map((p) => p.days), rr.map((p) => p.rr25), days) : NaN,
    bf25: bf.length ? interp(bf.map((p) => p.days), bf.map((p) => p.bf25), days) : NaN,
  };
}

export interface StrikeRow {
  strike: number;
  callOi: number;
  putOi: number;
  callVol: number;
  putVol: number;
}

export function oiByStrike(quotes: OptionQuote[]): StrikeRow[] {
  const m = new Map<number, StrikeRow>();
  for (const q of quotes) {
    const r = m.get(q.strike) ?? { strike: q.strike, callOi: 0, putOi: 0, callVol: 0, putVol: 0 };
    if (q.optionType === "call") {
      r.callOi += q.openInterest;
      r.callVol += q.volume24h ?? 0;
    } else {
      r.putOi += q.openInterest;
      r.putVol += q.volume24h ?? 0;
    }
    m.set(q.strike, r);
  }
  return [...m.values()].sort((a, b) => a.strike - b.strike);
}

/** Strike at which option holders' total intrinsic value at expiry is lowest. */
export function maxPain(quotes: OptionQuote[]) {
  const rows = oiByStrike(quotes);
  if (!rows.length) return NaN;
  let best = NaN;
  let bv = Infinity;
  for (const s of rows) {
    let pay = 0;
    for (const r of rows) pay += r.callOi * payoffAtExpiry("call", r.strike, s.strike) + r.putOi * payoffAtExpiry("put", r.strike, s.strike);
    if (pay < bv) [bv, best] = [pay, s.strike];
  }
  return best;
}

export function putCallRatios(quotes: OptionQuote[]) {
  let co = 0, po = 0, cv = 0, pv = 0;
  for (const q of quotes) {
    if (q.optionType === "call") {
      co += q.openInterest;
      cv += q.volume24h ?? 0;
    } else {
      po += q.openInterest;
      pv += q.volume24h ?? 0;
    }
  }
  return { oi: co ? po / co : NaN, volume: cv ? pv / cv : NaN, callOi: co, putOi: po, callVol: cv, putVol: pv };
}

/**
 * Dealer gamma exposure convention (the common "SpotGamma" one): customers
 * are net long calls and net short puts, so dealers are long call gamma and
 * short put gamma. GEX in $ per 1% move of spot: Γ · OI · S² · 1%.
 * Gamma is recomputed from each quote's IV so every venue uses the same units.
 */
function quoteGex(q: OptionQuote, S: number, now: number, spotRef: number) {
  // Move each quote's own forward proportionally with the hypothetical spot.
  const F = q.underlyingPrice * (S / spotRef);
  const g = b76Gamma(F, q.strike, yearsTo(q.expiry, now), q.markIv);
  const v = g * q.openInterest * S * S * 0.01;
  return q.optionType === "call" ? v : -v;
}

export interface ExposureRow {
  strike: number;
  callGex: number;
  putGex: number;
  netGex: number;
  /** Net delta exposure in $ (Δ · OI · S), calls +, puts −. */
  dex: number;
}

export function exposureByStrike(quotes: OptionQuote[], spot: number, now = Date.now()): ExposureRow[] {
  const m = new Map<number, ExposureRow>();
  for (const q of quotes) {
    if (!(q.markIv > 0) || !(q.openInterest > 0)) continue;
    const r = m.get(q.strike) ?? { strike: q.strike, callGex: 0, putGex: 0, netGex: 0, dex: 0 };
    const gx = quoteGex(q, spot, now, spot);
    if (q.optionType === "call") r.callGex += gx;
    else r.putGex += gx;
    r.netGex += gx;
    const d = b76Delta(q.optionType, q.underlyingPrice, q.strike, yearsTo(q.expiry, now), q.markIv);
    r.dex += d * q.openInterest * spot;
    m.set(q.strike, r);
  }
  return [...m.values()].sort((a, b) => a.strike - b.strike);
}

export function totalGex(quotes: OptionQuote[], spot: number, now = Date.now(), spotRef = spot) {
  let s = 0;
  for (const q of quotes) if (q.markIv > 0 && q.openInterest > 0) s += quoteGex(q, spot, now, spotRef);
  return s;
}

/** GEX profile over hypothetical spot levels and the zero-gamma (flip) level nearest spot. */
export function gammaProfile(quotes: OptionQuote[], spot: number, range = 0.25, steps = 61, now = Date.now()) {
  const live = quotes.filter((q) => q.markIv > 0 && q.openInterest > 0);
  const pts: { spot: number; gex: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const S = spot * (1 - range + (2 * range * i) / (steps - 1));
    pts.push({ spot: S, gex: totalGex(live, S, now, spot) });
  }
  let flip = NaN;
  let bestDist = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a.gex === 0 || Math.sign(a.gex) !== Math.sign(b.gex)) {
      const x = a.spot + ((0 - a.gex) * (b.spot - a.spot)) / (b.gex - a.gex || 1);
      const d = Math.abs(x - spot);
      if (d < bestDist) [bestDist, flip] = [d, x];
    }
  }
  return { points: pts, flip };
}

/** One snapshot of chain-level metrics; also the shape the snapshotter stores. */
export interface ChainMetrics {
  time: number;
  spot: number;
  atm7: number; atm30: number; atm60: number; atm90: number;
  rr25_7: number; rr25_30: number; rr25_60: number; rr25_90: number;
  bf25_7: number; bf25_30: number; bf25_60: number; bf25_90: number;
  pcrOi: number;
  pcrVol: number;
  gex: number;
  zeroGamma: number;
  maxPain: number;
  oiUsd: number;
}

export const METRIC_KEYS = [
  "atm7", "atm30", "atm60", "atm90",
  "rr25_7", "rr25_30", "rr25_60", "rr25_90",
  "bf25_7", "bf25_30", "bf25_60", "bf25_90",
  "pcrOi", "pcrVol", "gex", "zeroGamma", "maxPain", "oiUsd", "spot",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export function chainMetrics(quotes: OptionQuote[], now = Date.now()): ChainMetrics | null {
  if (!quotes.length) return null;
  const pv = primaryVenue(quotes);
  const ivQuotes = quotes.filter((q) => q.venue === pv);
  const term = termStructure(ivQuotes, now);
  const cm = Object.fromEntries(TENORS.map((d) => [d, constantMaturity(term, d)])) as Record<Tenor, ReturnType<typeof constantMaturity>>;
  const near = groupByExpiry(quotes).find(([e]) => e - now > 6 * 3600_000);
  const spot = forwardOf(groupByExpiry(quotes)[0][1]);
  const pcr = putCallRatios(quotes);
  return {
    time: now,
    spot,
    atm7: cm[7].atm, atm30: cm[30].atm, atm60: cm[60].atm, atm90: cm[90].atm,
    rr25_7: cm[7].rr25, rr25_30: cm[30].rr25, rr25_60: cm[60].rr25, rr25_90: cm[90].rr25,
    bf25_7: cm[7].bf25, bf25_30: cm[30].bf25, bf25_60: cm[60].bf25, bf25_90: cm[90].bf25,
    pcrOi: pcr.oi,
    pcrVol: pcr.volume,
    gex: totalGex(quotes, spot, now),
    zeroGamma: gammaProfile(quotes, spot, 0.25, 41, now).flip,
    maxPain: near ? maxPain(near[1]) : NaN,
    oiUsd: quotes.reduce((s, q) => s + q.openInterest * q.underlyingPrice, 0),
  };
}
