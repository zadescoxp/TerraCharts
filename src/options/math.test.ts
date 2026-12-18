import { describe, expect, it } from "vitest";
import { b76Delta, b76Gamma, b76Greeks, b76Price, impliedVol, interp, ncdf, payoffAtExpiry } from "./math";

describe("ncdf", () => {
  it("matches known values", () => {
    expect(ncdf(0)).toBeCloseTo(0.5, 14);
    expect(ncdf(1)).toBeCloseTo(0.8413447460685429, 12);
    expect(ncdf(-1.96)).toBeCloseTo(0.024997895148220435, 12);
    expect(ncdf(8)).toBeCloseTo(1, 12);
  });
});

describe("Black-76", () => {
  const base = { F: 100, K: 100, T: 1, sigma: 0.2 };
  it("prices ATM call ≈ 0.4·F·σ√T and satisfies put-call parity", () => {
    const c = b76Price({ ...base, kind: "call" });
    const p = b76Price({ ...base, kind: "put" });
    expect(c).toBeCloseTo(7.965567455405804, 9);
    expect(c - p).toBeCloseTo(0, 10);
    const r = 0.05;
    const c2 = b76Price({ ...base, K: 90, kind: "call", r });
    const p2 = b76Price({ ...base, K: 90, kind: "put", r });
    expect(c2 - p2).toBeCloseTo(Math.exp(-r) * (100 - 90), 10);
  });

  it("greeks match finite differences", () => {
    for (const kind of ["call", "put"] as const) {
      const inp = { kind, F: 45000, K: 50000, T: 0.25, sigma: 0.55 };
      const g = b76Greeks(inp);
      const h = 1;
      const up = b76Price({ ...inp, F: inp.F + h });
      const dn = b76Price({ ...inp, F: inp.F - h });
      const mid = b76Price(inp);
      expect(g.delta).toBeCloseTo((up - dn) / (2 * h), 6);
      expect(g.gamma).toBeCloseTo((up - 2 * mid + dn) / (h * h), 7);
      const vUp = b76Price({ ...inp, sigma: inp.sigma + 0.0001 });
      const vDn = b76Price({ ...inp, sigma: inp.sigma - 0.0001 });
      expect(g.vega).toBeCloseTo(((vUp - vDn) / 0.0002) / 100, 4);
      const dt = 1 / 365;
      const tomorrow = b76Price({ ...inp, T: inp.T - dt });
      expect(Math.abs(g.theta - (tomorrow - mid)) / Math.abs(g.theta)).toBeLessThan(0.01);
      expect(b76Delta(kind, inp.F, inp.K, inp.T, inp.sigma)).toBeCloseTo(g.delta, 12);
      expect(b76Gamma(inp.F, inp.K, inp.T, inp.sigma)).toBeCloseTo(g.gamma, 14);
    }
  });

  it("handles expiry and zero vol as intrinsic", () => {
    expect(b76Price({ kind: "call", F: 110, K: 100, T: 0, sigma: 0.5 })).toBe(10);
    expect(b76Price({ kind: "put", F: 110, K: 100, T: 1, sigma: 0 })).toBe(0);
    expect(b76Greeks({ kind: "call", F: 110, K: 100, T: 0, sigma: 0.5 }).delta).toBe(1);
  });
});

describe("impliedVol", () => {
  it("round-trips across moneyness, tenor and vol", () => {
    for (const kind of ["call", "put"] as const)
      for (const K of [20000, 40000, 45000, 50000, 90000])
        for (const T of [1 / 365, 0.1, 1, 2])
          for (const sigma of [0.2, 0.6, 1.5]) {
            const price = b76Price({ kind, F: 45000, K, T, sigma });
            const tv = price - payoffAtExpiry(kind, K, 45000);
            if (tv < 1e-3) continue; // no time value left: vol is not identifiable
            const iv = impliedVol(price, { kind, F: 45000, K, T });
            expect(iv).toBeCloseTo(sigma, 4);
          }
  });

  it("returns NaN outside arbitrage bounds", () => {
    expect(impliedVol(5, { kind: "call", F: 100, K: 90, T: 1 })).toBeNaN();
    expect(impliedVol(101, { kind: "call", F: 100, K: 90, T: 1 })).toBeNaN();
  });
});

describe("helpers", () => {
  it("payoff and interp", () => {
    expect(payoffAtExpiry("call", 100, 120)).toBe(20);
    expect(payoffAtExpiry("put", 100, 120)).toBe(0);
    expect(interp([0, 10], [0, 100], 2.5)).toBe(25);
    expect(interp([0, 10], [0, 100], -1)).toBe(0);
    expect(interp([0, 10], [0, 100], 11)).toBe(100);
  });
});
