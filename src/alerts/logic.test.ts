import { describe as suite, expect, it } from "vitest";
import { describe, mergeAlerts, parseAlerts, reachedIn, resolutionFor, step, type Alert } from "./logic";

const alert = (p: Partial<Alert> = {}): Alert => ({
  id: "a", instrumentId: "binance:perp:BTCUSDT", label: "BTC-PERP", metric: "price", op: "above", value: 100,
  repeat: false, note: "", status: "active", armed: true, createdAt: 1, updatedAt: 1, ...p,
});
const bar = (time: number, low: number, high: number) => ({ time, open: low, close: high, low, high, volume: 1 });

suite("alerts", () => {
  it("fires once at the level", () => {
    expect(step(alert(), 99.9, 5)).toBeNull();
    const fired = step(alert(), 100, 5)!;
    expect(fired).toMatchObject({ status: "done", firedAt: 5, firedValue: 100, seen: false });
    expect(step(fired, 120, 6)).toBeNull();
    expect(step(alert({ op: "below" }), 100.1, 5)).toBeNull();
    expect(step(alert({ op: "below" }), 99, 5)?.status).toBe("done");
  });

  it("ignores paused and removed alerts and missing readings", () => {
    expect(step(alert({ status: "paused" }), 200, 5)).toBeNull();
    expect(step(alert({ deleted: true }), 200, 5)).toBeNull();
    expect(step(alert(), NaN, 5)).toBeNull();
  });

  it("repeats only after the price moves back", () => {
    const fired = step(alert({ repeat: true }), 101, 5)!;
    expect(fired).toMatchObject({ status: "active", armed: false });
    expect(step(fired, 99.95, 6)).toBeNull(); // hovering at the level
    const ready = step(fired, 99, 7)!;
    expect(ready.armed).toBe(true);
    expect(step(ready, 100, 8)?.firedAt).toBe(8);
  });

  it("finds a level reached while away, not before the alert existed", () => {
    const bars = [bar(10, 90, 130), bar(20, 90, 95), bar(30, 94, 101)];
    expect(reachedIn(alert(), bars, 15)?.time).toBe(30);
    expect(reachedIn(alert({ op: "below", value: 92 }), bars, 15)?.time).toBe(20);
    expect(reachedIn(alert({ value: 200 }), bars, 0)).toBeUndefined();
  });

  it("picks candles that fit one request", () => {
    expect(resolutionFor(36e5)).toBe("1m");
    expect(resolutionFor(2 * 864e5)).toBe("5m");
    expect(resolutionFor(30 * 864e5)).toBe("1h");
    expect(resolutionFor(400 * 864e5)).toBe("1d");
  });

  it("keeps the latest version from two devices, including removals", () => {
    const merged = mergeAlerts([alert({ updatedAt: 5, status: "done" }), alert({ id: "b", createdAt: 2 })], [alert({ updatedAt: 3 }), alert({ id: "b", createdAt: 2, updatedAt: 9, deleted: true })], 10);
    expect(merged.map((a) => [a.id, a.status, !!a.deleted])).toEqual([["b", "active", true], ["a", "done", false]]);
    expect(mergeAlerts([alert({ deleted: true })], [], 40 * 864e5)).toEqual([]);
  });

  it("drops damaged entries", () => {
    expect(parseAlerts({})).toBeNull();
    expect(parseAlerts([alert(), { id: "x" }, null])).toHaveLength(1);
  });

  it("reads as a sentence", () => {
    expect(describe(alert(), String)).toBe("Price rises to 100");
    expect(describe(alert({ op: "below" }), String, true)).toBe("Price fell to 100");
    expect(describe(alert({ metric: "funding", op: "below", value: -0.0001 }), String)).toBe("Funding goes below -0.01%");
  });
});
