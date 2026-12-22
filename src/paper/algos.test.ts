import { describe as suite, expect, it } from "vitest";
import { act, backtest, isSetup, mergeAlgos, operand, play, PRESETS, ruleText, setupProblem, signals, warmup, type Algo, type AlgoSetup, type Rule } from "./algos";
import { DEFAULT_CONFIG, emptyState, keyOf, type Config } from "./logic";

const M = "hyperliquid:perp:BTC";
const free: Config = { ...DEFAULT_CONFIG, takerFee: 0, makerFee: 0, slippage: 0, maintenance: 0 };
/** Candles that open at the close before and move straight to the next one. */
const bars = (...closes: number[]) =>
  closes.map((close, i) => {
    const open = closes[i - 1] ?? close;
    return { time: (i + 1) * 60_000, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: i + 1 };
  });
const over = (v: number): Rule => ({ left: operand("price"), op: "crosses-above", right: operand("number", v) });
const under = (v: number): Rule => ({ left: operand("price"), op: "crosses-below", right: operand("number", v) });
const setup = (p: Partial<AlgoSetup> = {}): AlgoSetup => ({
  name: "Test", instrumentId: M, label: "BTC-PERP", resolution: "1m", direction: "long", buy: [over(100)], sell: [under(100)],
  size: { unit: "usd", value: 1000 }, leverage: 1, ...p,
});
const on = (v: boolean[]) => v.flatMap((x, i) => (x ? [i] : []));

suite("rules", () => {
  it("sees a cross once, at the candle that makes it", () => {
    const s = signals(setup(), bars(99, 101, 102, 98, 100, 101));
    expect(on(s.buy)).toEqual([1, 5]);
    expect(on(s.sell)).toEqual([3]);
  });

  it("needs all rules, and enough candles", () => {
    const up: Rule = { left: operand("price"), op: "above", right: operand("sma", 3) };
    // Averages of 3: –, –, 2, 3, 3.33 (closes 1 2 3 4 3)
    expect(on(signals({ buy: [up], sell: [] }, bars(1, 2, 3, 4, 3)).buy)).toEqual([2, 3]);
    expect(on(signals({ buy: [up, over(3.5)], sell: [] }, bars(1, 2, 3, 4, 3)).buy)).toEqual([3]);
    expect(on(signals({ buy: [], sell: [] }, bars(1, 2)).buy)).toEqual([]);
  });

  it("compares with the high before this candle, and changes in percent", () => {
    const breakout: Rule = { left: operand("price"), op: "above", right: operand("highest", 2) };
    expect(on(signals({ buy: [breakout], sell: [] }, bars(1, 2, 3, 2, 2)).buy)).toEqual([2]);
    const jump: Rule = { left: operand("change", 1), op: "above", right: operand("number", 9.9) };
    expect(on(signals({ buy: [jump], sell: [] }, bars(100, 110, 115)).buy)).toEqual([1]);
  });

  it("never looks ahead", () => {
    const all = bars(...Array.from({ length: 300 }, (_, i) => 100 + 20 * Math.sin(i / 7) + (i % 5)));
    for (const { setup: s } of PRESETS) {
      const full = signals(s, all), part = signals(s, all.slice(0, 200));
      expect(full.buy.slice(0, 200)).toEqual(part.buy);
      expect(full.sell.slice(0, 200)).toEqual(part.sell);
    }
  });

  it("reads as a sentence and knows how much history it needs", () => {
    expect(ruleText({ left: operand("rsi", 14), op: "crosses-below", right: operand("number", 30) })).toBe("RSI 14 crosses below 30");
    expect(warmup({ buy: [{ left: operand("sma", 200), op: "above", right: operand("price") }], sell: [] })).toBe(202);
    expect(warmup({ buy: [{ left: operand("ema", 21), op: "above", right: operand("price") }], sell: [] })).toBe(106);
  });
});

suite("trading", () => {
  const [, next] = bars(100, 110);
  const algo = { ...setup(), id: "x" };
  it("opens, closes and turns around", () => {
    const long = act(algo, true, false, emptyState(1000), next, free);
    expect(long.entries).toMatchObject([{ id: "x:120000:open", side: 1, qty: 10, price: 100 }]);
    expect(act(algo, true, false, long.state, next, free).entries).toHaveLength(0);
    expect(act(algo, false, true, long.state, next, free).entries).toMatchObject([{ id: "x:120000:close", reduce: true }]);
    const both = act({ ...algo, direction: "both" }, false, true, long.state, next, free);
    expect(both.entries.map((e) => e.id)).toEqual(["x:120000:close", "x:120000:open"]);
    expect(both.state.positions[keyOf("x", M)].side).toBe(-1);
    expect(act(algo, false, true, emptyState(1000), next, free).entries).toHaveLength(0);
    expect(act(algo, true, true, emptyState(1000), next, free).entries).toHaveLength(0);
  });

  it("sets the stop and target from the price it got", () => {
    const r = act({ ...algo, stop: 0.1, target: 0.2 }, true, false, emptyState(5000), next, { ...free, slippage: 0.01 });
    const p = r.state.positions[keyOf("x", M)];
    expect(p.entry).toBeCloseTo(101);
    expect(p.sl).toBeCloseTo(90.9);
    expect(p.tp).toBeCloseTo(121.2);
  });

  it("says when it cannot trade", () => {
    expect(act(algo, true, false, emptyState(10), next, free)).toMatchObject({ entries: [], problem: "Not enough free balance" });
    expect(act(algo, true, false, emptyState(1000), next, free, 100).problem).toMatch(/smaller/);
  });

  it("puts all of the balance to work and still pays the fee", () => {
    const r = act({ ...algo, size: { unit: "percent", value: 1 } }, true, false, emptyState(1000), next, { ...free, takerFee: 0.01, slippage: 0.01 });
    expect(r.entries).toHaveLength(1);
    expect(r.state.positions[keyOf("x", M)].margin).toBeCloseTo(1000 / 1.01, 3);
  });

  it("makes the same trades in one go and after a break", () => {
    const x = { ...algo, direction: "both" as const, stop: 0.03 };
    const all = bars(...Array.from({ length: 120 }, (_, i) => 100 + 6 * Math.sin(i / 3) + (i % 4)));
    const go = (from: number, to: number, start = emptyState(10_000)) => {
      let state = start;
      const ids: string[] = [];
      const seen = all.slice(0, to);
      for (let i = from; i < to; i++) {
        const r = play(x, seen, i, signals(x, seen), state, free);
        state = r.state;
        ids.push(...r.entries.map((e) => `${e.id}@${e.time}`));
      }
      return { state, ids };
    };
    const once = go(0, 120);
    const first = go(0, 57), rest = go(57, 120, first.state);
    expect(once.ids.length).toBeGreaterThan(10);
    expect([...first.ids, ...rest.ids]).toEqual(once.ids);
    expect(rest.state.cash).toBeCloseTo(once.state.cash);
  });
});

suite("backtest", () => {
  it("trades at the next open and adds up", () => {
    // Crosses 100 at the close of 101, buys 1000/101 at the next open, sells at the open after the close of 98.
    const r = backtest(setup(), bars(99, 101, 110, 98, 95), free, 1000)!;
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ entry: 101, exit: 98, openedAt: 180_000, closedAt: 300_000 });
    const qty = 1000 / 101;
    expect(r.result).toBeCloseTo((-3 * qty) / 1000);
    // The best close was 110, the worst after it 98.
    const top = 1000 + 9 * qty, low = 1000 - 3 * qty;
    expect(r.drawdown).toBeCloseTo((top - low) / top);
    expect(r.holdResult).toBeCloseTo(95 / 99 - 1);
    expect(r.open).toBe(0);
  });

  it("takes fees, slippage and funding from the result", () => {
    const b = bars(99, 101, 101, 101, 98, 98);
    const at = (cfg: Config, funding: { time: number; value: number }[] = []) => backtest(setup({ size: { unit: "usd", value: 500 } }), b, cfg, 1000, funding)!;
    const plain = at(free).result;
    const fees = at({ ...free, takerFee: 0.001 });
    expect(fees.totals.fees).toBeCloseTo(0.5 + 0.5 * (98 / 101));
    expect(fees.result).toBeLessThan(plain);
    expect(at({ ...free, slippage: 0.001 }).result).toBeLessThan(plain);
    const paid = at(free, [{ time: 120_000, value: 0.01 }, { time: 240_000, value: 0.01 }]);
    expect(paid.totals.funding).toBeCloseTo(-5); // only the second fell while it held 500
    expect(at({ ...free, funding: false }, [{ time: 240_000, value: 0.01 }]).totals.funding).toBe(0);
  });

  it("stops when the money is gone", () => {
    const r = backtest(setup({ size: { unit: "percent", value: 10 }, leverage: 10 }), bars(99, 101, 50, 99, 101, 102), free, 1000)!;
    expect(r.trades[0].why).toBe("liquidation");
    expect(r.result).toBeCloseTo(-1);
    expect(r.drawdown).toBeCloseTo(1);
    expect(r.trades).toHaveLength(1);
  });

  it("keeps the first candles for the indicators only", () => {
    const b = bars(99, 101, 99, 99, 101, 103, 98, 97);
    const r = backtest(setup(), b, free, 1000, [], 0, 3)!;
    expect([r.from, r.candles, r.equity.length]).toEqual([b[3].time, 5, 5]);
    expect(r.trades.map((t) => t.openedAt)).toEqual([b[5].time]); // not the cross at the second candle
    expect(r.holdResult).toBeCloseTo(97 / 99 - 1);
  });

  it("needs prices", () => {
    expect(backtest(setup(), bars(1, 2), free, 1000)).toBeNull();
    expect(backtest(setup(), bars(1, 2, 3, 4, 5), free, 1000, [], 0, 3)).toBeNull();
  });
});

suite("setups", () => {
  it("accepts every preset", () => {
    for (const p of PRESETS) {
      const s = setup(p.setup);
      expect(setupProblem(s)).toBe("");
      expect(isSetup(JSON.parse(JSON.stringify(s)))).toBe(true);
    }
  });
  it("says what is missing", () => {
    expect(setupProblem(setup({ name: " " }))).toMatch(/name/);
    expect(setupProblem(setup({ buy: [] }))).toMatch(/buy/);
    expect(setupProblem(setup({ sell: [] }))).toMatch(/when to close/);
    expect(setupProblem(setup({ sell: [], stop: 0.05 }))).toBe("");
    expect(setupProblem(setup({ size: { unit: "usd", value: 0 } }))).toMatch(/size/);
    expect(setupProblem(setup({ buy: [{ left: operand("rsi", 1), op: "above", right: operand("number", 1) }] }))).toMatch(/RSI: candles must be from 2 to 500/);
    expect(setupProblem(setup({ stop: 1 }))).toMatch(/stop loss/);
  });
  it("drops saved setups it cannot read", () => {
    expect(isSetup(setup({ buy: [{ left: { source: "toString" as never, args: [] }, op: "above", right: operand("price") }] }))).toBe(false);
    expect(isSetup(setup({ leverage: 0 }))).toBe(false);
  });
  it("keeps the newest of two copies, and removals", () => {
    const a: Algo = { ...setup(), id: "a", status: "running", startedAt: 0, createdAt: 0, updatedAt: 1 };
    expect(mergeAlgos([a], [{ ...a, updatedAt: 2, deleted: true }], 3)[0].deleted).toBe(true);
    expect(mergeAlgos([{ ...a, updatedAt: 2, deleted: true }], [a], 31 * 864e5)).toEqual([]);
  });
});
