import { describe, expect, it } from "vitest";
import type { OptionQuote } from "@/core/types";
import { atmIv, chainMetrics, constantMaturity, exposureByStrike, gammaProfile, ivAtCallDelta, maxPain, putCallRatios, smile, termStructure } from "./analytics";
import { DAY_MS } from "./math";

const NOW = Date.UTC(2026, 11, 18, 8);
const F = 45000;

function q(expiryDays: number, strike: number, optionType: "call" | "put", iv: number, oi = 10): OptionQuote {
  return {
    instrumentId: `test:option:${expiryDays}-${strike}-${optionType}`,
    venue: "deribit",
    base: "BTC",
    expiry: NOW + expiryDays * DAY_MS,
    strike,
    optionType,
    mark: 0,
    markIv: iv,
    greeks: { delta: 0, gamma: 0, vega: 0, theta: 0 },
    openInterest: oi,
    volume24h: oi / 2,
    underlyingPrice: F,
    timestamp: NOW,
  };
}

/** Skewed smile: puts richer than calls. */
function chain(days: number, base = 0.5) {
  const out: OptionQuote[] = [];
  for (let k = 25000; k <= 70000; k += 2500) {
    const m = Math.log(k / F);
    const iv = base + 0.4 * m * m - 0.1 * m;
    out.push(q(days, k, "call", iv), q(days, k, "put", iv, 15));
  }
  return out;
}

describe("smile & term structure", () => {
  it("uses OTM quotes and finds ATM / skew", () => {
    const pts = smile(chain(30), F);
    expect(pts.every((p) => p.iv > 0)).toBe(true);
    expect(atmIv(pts)).toBeCloseTo(0.5, 2);
    // Put wing richer → RR negative, BF positive.
    const c25 = ivAtCallDelta(pts, 0.25);
    const p25 = ivAtCallDelta(pts, 0.75);
    expect(c25 - p25).toBeLessThan(0);
    expect(0.5 * (c25 + p25) - 0.5).toBeGreaterThan(0);
  });

  it("interpolates constant maturity in total variance", () => {
    const term = termStructure([...chain(14, 0.4), ...chain(60, 0.6)], NOW);
    expect(term).toHaveLength(2);
    const cm = constantMaturity(term, 30);
    expect(cm.atm).toBeGreaterThan(0.4);
    expect(cm.atm).toBeLessThan(0.6);
    expect(constantMaturity(term, 14).atm).toBeCloseTo(term[0].atm, 6);
  });
});

describe("positioning", () => {
  it("max pain sits where holders lose most", () => {
    // S=40k pays 50·10k (puts); 45k pays 100·5k + 50·5k; 50k pays 100·10k + 1·5k.
    const qs = [q(7, 40000, "call", 0.5, 100), q(7, 45000, "call", 0.5, 1), q(7, 50000, "put", 0.5, 50)];
    expect(maxPain(qs)).toBe(40000);
  });

  it("put/call ratios", () => {
    const r = putCallRatios(chain(30));
    expect(r.oi).toBeCloseTo(1.5, 6);
  });

  it("GEX signs and zero-gamma flip", () => {
    const qs = [q(30, 40000, "put", 0.5, 200), q(30, 50000, "call", 0.5, 200)];
    const rows = exposureByStrike(qs, F, NOW);
    expect(rows.find((r) => r.strike === 40000)!.netGex).toBeLessThan(0);
    expect(rows.find((r) => r.strike === 50000)!.netGex).toBeGreaterThan(0);
    const { flip } = gammaProfile(qs, F, 0.25, 101, NOW);
    expect(flip).toBeGreaterThan(40000);
    expect(flip).toBeLessThan(50000);
  });

  it("chainMetrics produces finite headline numbers", () => {
    const m = chainMetrics([...chain(7), ...chain(30), ...chain(90)], NOW)!;
    expect(m.atm30).toBeCloseTo(0.5, 1);
    expect(Number.isFinite(m.rr25_30)).toBe(true);
    expect(Number.isFinite(m.gex)).toBe(true);
    expect(m.pcrOi).toBeCloseTo(1.5, 6);
  });
});
