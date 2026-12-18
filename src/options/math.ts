/**
 * Option pricing math shared by server (normalisers, snapshotter) and client
 * (panels, payoff builder). Pure functions, no dependencies.
 *
 * We price on the forward with Black-76 (Black-Scholes on a forward with
 * discounting). Crypto venues quote underlying/forward prices per expiry, so
 * this is the natural model; with r = 0 it is identical to Black-Scholes with
 * zero carry.
 *
 * Greek units (used everywhere in TerraCharts, per 1 unit of underlying):
 *   delta  dV/dF
 *   gamma  d²V/dF² (per $1 move)
 *   vega   $ per 1 vol point (0.01)
 *   theta  $ per calendar day
 *   rho    $ per 1% rate move
 */

export type OptionKind = "call" | "put";

export const YEAR_MS = 365 * 24 * 3600 * 1000;
export const DAY_MS = 24 * 3600 * 1000;

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** Standard normal pdf. */
export function npdf(x: number) {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/** Standard normal cdf (Hart 1968 / West 2005 double-precision algorithm, |err| < 1e-14). */
export function ncdf(x: number) {
  const z = Math.abs(x);
  let c: number;
  if (z > 37) c = 0;
  else {
    const e = Math.exp(-0.5 * z * z);
    if (z < 7.07106781186547) {
      let n = 3.52624965998911e-2 * z + 0.700383064443688;
      n = n * z + 6.37396220353165;
      n = n * z + 33.912866078383;
      n = n * z + 112.079291497871;
      n = n * z + 221.213596169931;
      n = n * z + 220.206867912376;
      let d = 8.83883476483184e-2 * z + 1.75566716318264;
      d = d * z + 16.064177579207;
      d = d * z + 86.7807322029461;
      d = d * z + 296.564248779674;
      d = d * z + 637.333633378831;
      d = d * z + 793.826512519948;
      d = d * z + 440.413735824752;
      c = (e * n) / d;
    } else {
      let b = z + 0.65;
      b = z + 4 / b;
      b = z + 3 / b;
      b = z + 2 / b;
      b = z + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}

/** Years between two ms timestamps (floored at a few minutes to avoid singularities). */
export function yearsTo(expiry: number, now = Date.now()) {
  return Math.max((expiry - now) / YEAR_MS, 1e-5);
}

export interface PriceInput {
  kind: OptionKind;
  /** Forward (or spot with r = q = 0). */
  F: number;
  K: number;
  /** Years to expiry. */
  T: number;
  /** Vol as decimal. */
  sigma: number;
  /** Discount rate, decimal. Default 0. */
  r?: number;
}

/** Black-76 price in the same currency as F and K. */
export function b76Price({ kind, F, K, T, sigma, r = 0 }: PriceInput): number {
  const df = Math.exp(-r * T);
  if (T <= 0 || sigma <= 0) return df * Math.max(kind === "call" ? F - K : K - F, 0);
  const sT = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / sT;
  const d2 = d1 - sT;
  return kind === "call"
    ? df * (F * ncdf(d1) - K * ncdf(d2))
    : df * (K * ncdf(-d2) - F * ncdf(-d1));
}

export interface GreeksOut {
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  rho: number;
}

/** Black-76 greeks in TerraCharts units (see file header). */
export function b76Greeks({ kind, F, K, T, sigma, r = 0 }: PriceInput): GreeksOut {
  const df = Math.exp(-r * T);
  if (T <= 0 || sigma <= 0 || F <= 0 || K <= 0) {
    const itm = kind === "call" ? F > K : F < K;
    return { delta: itm ? (kind === "call" ? df : -df) : 0, gamma: 0, vega: 0, theta: 0, rho: 0 };
  }
  const sqT = Math.sqrt(T);
  const sT = sigma * sqT;
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / sT;
  const d2 = d1 - sT;
  const pdf = npdf(d1);
  const price = b76Price({ kind, F, K, T, sigma, r });
  const delta = kind === "call" ? df * ncdf(d1) : -df * ncdf(-d1);
  const gamma = (df * pdf) / (F * sT);
  const vega = (df * F * pdf * sqT) / 100;
  // dV/dt (calendar) = -dV/dT; for Black-76: -df F n(d1) σ / (2√T) + r V
  const thetaYear = -(df * F * pdf * sigma) / (2 * sqT) + r * price;
  const theta = thetaYear / 365;
  const rho = (-T * price) / 100;
  return { delta, gamma, vega, theta, rho };
}

/** Delta only (cheaper; used for smile-by-delta). */
export function b76Delta(kind: OptionKind, F: number, K: number, T: number, sigma: number) {
  if (T <= 0 || sigma <= 0) return kind === "call" ? (F > K ? 1 : 0) : F < K ? -1 : 0;
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / (sigma * Math.sqrt(T));
  return kind === "call" ? ncdf(d1) : -ncdf(-d1);
}

/** Gamma only, per $1, per unit underlying. */
export function b76Gamma(F: number, K: number, T: number, sigma: number) {
  if (T <= 0 || sigma <= 0 || F <= 0 || K <= 0) return 0;
  const sT = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * sigma * sigma * T) / sT;
  return npdf(d1) / (F * sT);
}

/**
 * Implied vol from a price (same currency as F/K). Newton-Raphson with a
 * bisection safeguard. Returns NaN when the price is outside no-arbitrage bounds.
 */
export function impliedVol(
  price: number,
  input: Omit<PriceInput, "sigma">,
  opts: { tol?: number; maxIter?: number } = {},
): number {
  const { kind, F, K, T, r = 0 } = input;
  const tol = opts.tol ?? 1e-8;
  const maxIter = opts.maxIter ?? 100;
  const df = Math.exp(-r * T);
  const intrinsic = df * Math.max(kind === "call" ? F - K : K - F, 0);
  const upper = df * (kind === "call" ? F : K);
  if (!(price > intrinsic - 1e-12) || !(price < upper) || T <= 0) return NaN;
  if (price - intrinsic < 1e-12 * Math.max(F, 1)) return NaN;

  let lo = 1e-4;
  let hi = 10;
  // Brenner–Subrahmanyam initial guess, clamped.
  let s = Math.min(Math.max(Math.sqrt((2 * Math.PI) / T) * (price / (df * F)), 0.05), 3);
  for (let i = 0; i < maxIter; i++) {
    const p = b76Price({ kind, F, K, T, sigma: s, r });
    const diff = p - price;
    if (Math.abs(diff) < tol * (price - intrinsic) || hi - lo < 1e-10) return s;
    if (diff > 0) hi = s;
    else lo = s;
    const v = b76Greeks({ kind, F, K, T, sigma: s, r }).vega * 100;
    let next = v > 1e-12 ? s - diff / v : NaN;
    if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
    if (Math.abs(next - s) < 1e-10) return next;
    s = next;
  }
  return s;
}

/** Payoff at expiry per unit (long one option). */
export function payoffAtExpiry(kind: OptionKind, K: number, S: number) {
  return kind === "call" ? Math.max(S - K, 0) : Math.max(K - S, 0);
}

/** Linear interpolation of y at x over sorted xs. Clamps at the ends. */
export function interp(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 0) return NaN;
  if (n === 1 || x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const w = (x - xs[lo]) / (xs[hi] - xs[lo] || 1);
  return ys[lo] + w * (ys[hi] - ys[lo]);
}
