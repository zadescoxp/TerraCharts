import "server-only";
import type { OptionQuote } from "@/core/types";
import { b76Greeks, impliedVol, yearsTo } from "@/options/math";

export { parseDmy } from "@/options/deribit";

/** "261225" (YYMMDD) → ms at 08:00 UTC. */
export function parseYymmdd(code: string) {
  const m = /^(\d{2})(\d{2})(\d{2})$/.exec(code);
  if (!m) return NaN;
  return Date.UTC(2000 + Number(m[1]), Number(m[2]) - 1, Number(m[3]), 8);
}

export const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export const pos = (v: unknown) => {
  const n = num(v);
  return n !== undefined && n > 0 ? n : undefined;
};

/**
 * Fill whatever a venue left out: IV from the mark price, greeks from IV
 * (Black-76 on the quote's underlying/forward). Drops quotes that cannot be
 * priced at all.
 */
export function finalizeQuote(q: OptionQuote, now = Date.now()): OptionQuote | null {
  if (!(q.strike > 0) || !(q.expiry > now) || !(q.underlyingPrice > 0)) return null;
  const T = yearsTo(q.expiry, now);
  const base = { kind: q.optionType, F: q.underlyingPrice, K: q.strike, T };
  if (!(q.markIv > 0) && q.mark > 0) {
    const iv = impliedVol(q.mark, base);
    if (Number.isFinite(iv)) q.markIv = iv;
  }
  if (!(q.markIv > 0)) q.markIv = 0;
  if (q.bidIv === undefined && q.bid && q.bid > 0) {
    const iv = impliedVol(q.bid, base);
    if (Number.isFinite(iv)) q.bidIv = iv;
  }
  if (q.askIv === undefined && q.ask && q.ask > 0) {
    const iv = impliedVol(q.ask, base);
    if (Number.isFinite(iv)) q.askIv = iv;
  }
  const g = q.greeks;
  const missing = !g || !Number.isFinite(g.delta) || !Number.isFinite(g.gamma) || (g.delta === 0 && g.gamma === 0 && g.vega === 0);
  if (missing && q.markIv > 0) {
    const c = b76Greeks({ ...base, sigma: q.markIv });
    q.greeks = { delta: c.delta, gamma: c.gamma, vega: c.vega, theta: c.theta, rho: c.rho };
  } else if (missing) {
    q.greeks = { delta: 0, gamma: 0, vega: 0, theta: 0 };
  }
  q.openInterest = Number.isFinite(q.openInterest) ? q.openInterest : 0;
  return q;
}

/** Run `fn` over items with limited concurrency. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

export async function getJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return (await r.json()) as T;
}

/** Result of one venue's chain fetch. */
export interface VenueChain {
  quotes: OptionQuote[];
  /** Spot index for the base on this venue. */
  index?: number;
}
