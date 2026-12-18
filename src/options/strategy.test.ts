import { describe, expect, it } from "vitest";
import { DAY_MS } from "./math";
import { netPremium, payoffCurve, strategyGreeks, strategyPnl, type Leg } from "./strategy";

const NOW = Date.UTC(2026, 11, 18, 8);
const EXP = NOW + 30 * DAY_MS;
const leg = (strike: number, optionType: "call" | "put", qty: number, entry: number): Leg => ({ expiry: EXP, strike, optionType, qty, entry, iv: 0.6 });

describe("strategy payoff", () => {
  it("long straddle: breakevens at K ± premium, unbounded profit", () => {
    const legs = [leg(45000, "call", 1, 3000), leg(45000, "put", 1, 3000)];
    const c = payoffCurve(legs, 45000, NOW)!;
    expect(netPremium(legs)).toBe(6000);
    expect(c.breakevens).toHaveLength(2);
    expect(c.breakevens[0]).toBeCloseTo(39000, -1);
    expect(c.breakevens[1]).toBeCloseTo(51000, -1);
    expect(c.maxLoss).toBeCloseTo(-6000, -2);
    expect(c.unboundedProfit).toBe(true);
    expect(c.unboundedLoss).toBe(false);
  });

  it("bull call spread is bounded both ways", () => {
    const legs = [leg(45000, "call", 1, 2500), leg(50000, "call", -1, 1000)];
    const c = payoffCurve(legs, 45000, NOW)!;
    expect(c.maxProfit).toBeCloseTo(5000 - 1500, 0);
    expect(c.maxLoss).toBeCloseTo(-1500, 0);
    expect(c.unboundedProfit).toBe(false);
    expect(c.unboundedLoss).toBe(false);
  });

  it("short call is unbounded loss; P&L today differs from expiry by time value", () => {
    const legs = [leg(50000, "call", -1, 1200)];
    const c = payoffCurve(legs, 45000, NOW)!;
    expect(c.unboundedLoss).toBe(true);
    expect(strategyPnl(legs, 45000, EXP)).toBeCloseTo(1200, 6);
    expect(strategyPnl(legs, 45000, NOW)).toBeLessThan(1200);
  });

  it("greeks aggregate with sign", () => {
    const long = strategyGreeks([leg(45000, "call", 1, 0)], 45000, NOW);
    const short = strategyGreeks([leg(45000, "call", -2, 0)], 45000, NOW);
    expect(short.delta).toBeCloseTo(-2 * long.delta, 10);
    expect(long.theta).toBeLessThan(0);
    expect(short.vega).toBeLessThan(0);
  });
});
