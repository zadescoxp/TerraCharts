/** Strategy payoff math (pure; used by the strategy panel and its tests). */
import { b76Greeks, b76Price, DAY_MS, payoffAtExpiry, yearsTo } from "./math";

export interface Leg {
  expiry: number;
  strike: number;
  optionType: "call" | "put";
  /** +long / −short, coin units. */
  qty: number;
  /** Entry premium per unit, USD. */
  entry: number;
  /** IV used to value the leg before expiry (decimal). */
  iv: number;
}

/** P&L of all legs at underlying S, evaluated at time `at` (ms). Expired legs pay intrinsic. */
export function strategyPnl(legs: Leg[], S: number, at: number, ivShift = 0) {
  let pnl = 0;
  for (const l of legs) {
    const value =
      l.expiry <= at
        ? payoffAtExpiry(l.optionType, l.strike, S)
        : b76Price({ kind: l.optionType, F: S, K: l.strike, T: yearsTo(l.expiry, at), sigma: Math.max(l.iv + ivShift, 0.01) });
    pnl += l.qty * (value - l.entry);
  }
  return pnl;
}

export function strategyGreeks(legs: Leg[], S: number, at: number, ivShift = 0) {
  const g = { delta: 0, gamma: 0, vega: 0, theta: 0 };
  for (const l of legs) {
    if (l.expiry <= at) continue;
    const x = b76Greeks({ kind: l.optionType, F: S, K: l.strike, T: yearsTo(l.expiry, at), sigma: Math.max(l.iv + ivShift, 0.01) });
    g.delta += l.qty * x.delta;
    g.gamma += l.qty * x.gamma;
    g.vega += l.qty * x.vega;
    g.theta += l.qty * x.theta;
  }
  return g;
}

/** Net premium: positive = debit paid. */
export const netPremium = (legs: Leg[]) => legs.reduce((s, l) => s + l.qty * l.entry, 0);

/** Price range worth plotting: around spot and every strike. */
export function payoffRange(legs: Leg[], spot: number): [number, number] {
  const ks = legs.map((l) => l.strike);
  const lo = Math.min(spot, ...ks);
  const hi = Math.max(spot, ...ks);
  const pad = Math.max((hi - lo) * 0.6, spot * 0.15);
  return [Math.max(lo - pad, spot * 0.05), hi + pad];
}

export interface PayoffCurve {
  xs: number[];
  expiry: number[];
  today: number[];
  breakevens: number[];
  maxProfit: number;
  maxLoss: number;
  /** Whether profit/loss keep growing past the plotted range. */
  unboundedProfit: boolean;
  unboundedLoss: boolean;
  /** The time "at expiry" refers to (first leg expiry). */
  firstExpiry: number;
}

export function payoffCurve(legs: Leg[], spot: number, now: number, daysForward = 0, ivShift = 0, n = 241): PayoffCurve | null {
  if (!legs.length || !(spot > 0)) return null;
  const [lo, hi] = payoffRange(legs, spot);
  const firstExpiry = Math.min(...legs.map((l) => l.expiry));
  const at = Math.min(now + daysForward * DAY_MS, firstExpiry - 60_000);
  const xs: number[] = [];
  const exp: number[] = [];
  const today: number[] = [];
  for (let i = 0; i < n; i++) {
    const S = lo + ((hi - lo) * i) / (n - 1);
    xs.push(S);
    exp.push(strategyPnl(legs, S, firstExpiry, ivShift));
    today.push(strategyPnl(legs, S, at, ivShift));
  }
  const breakevens: number[] = [];
  for (let i = 1; i < n; i++) {
    const a = exp[i - 1], b = exp[i];
    if ((a < 0 && b >= 0) || (a > 0 && b <= 0)) breakevens.push(xs[i - 1] + ((0 - a) * (xs[i] - xs[i - 1])) / (b - a));
  }
  // Payoff slope as S → ∞ is the net call quantity; the low side is bounded (S ≥ 0).
  const slopeHi = legs.reduce((s, l) => s + (l.optionType === "call" ? l.qty : 0), 0);
  return {
    xs,
    expiry: exp,
    today,
    breakevens,
    maxProfit: Math.max(...exp),
    maxLoss: Math.min(...exp),
    unboundedProfit: slopeHi > 1e-9,
    unboundedLoss: slopeHi < -1e-9,
    firstExpiry,
  };
}
