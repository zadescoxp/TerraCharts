import { describe as suite, expect, it } from "vitest";
import {
  addEntries, apply, compact, DEFAULT_CONFIG, emptyState, freeCash, fundingDue, isEntry, isOrder, keyOf, levelsProblem, liquidationPrice, maxValue,
  mergeAccounts, mergeOrders, newAccount, openPnl, parseAccount, parseConfig, roundQty, rowsOf, tick, totalsOf, trade, waitingAt, waitProblem, walk,
  type Config, type Entry, type Fill, type Order, type State,
} from "./logic";

const M = "hyperliquid:perp:BTC";
const free: Config = { ...DEFAULT_CONFIG, takerFee: 0, makerFee: 0, slippage: 0, maintenance: 0 };
const costly: Config = { ...free, takerFee: 0.001, makerFee: 0.0002, slippage: 0.01 };
const fill = (p: Partial<Fill> = {}): Fill => ({
  kind: "fill", id: "a", time: 1, book: "", instrumentId: M, label: "BTC-PERP", side: 1, qty: 1, price: 100, ref: 100, fee: 0, why: "market", leverage: 1, ...p,
});
const order = (p: Partial<Order> = {}): Order => ({
  id: "o", instrumentId: M, label: "BTC-PERP", side: 1, type: "limit", price: 90, qty: 1, leverage: 1, status: "open", createdAt: 1, updatedAt: 1, ...p,
});
const bar = (open: number, high: number, low: number, close: number, time = 1000) => ({ time, open, high, low, close, volume: 1 });
const pos = (s: State, book = "") => s.positions[keyOf(book, M)];
const run = (entries: Entry[], cash = 1000) => entries.reduce(apply, emptyState(cash));

suite("positions", () => {
  it("averages the entry, then banks part of the profit", () => {
    const s = run([fill({ fee: 1 }), fill({ id: "b", price: 120, fee: 1 }), fill({ id: "c", side: -1, price: 130, fee: 1 })]);
    expect(pos(s)).toMatchObject({ id: "a", side: 1, qty: 1, entry: 110, margin: 110, peak: 2 });
    expect(s.cash).toBe(1000 + 20 - 3);
    expect(freeCash(s)).toBe(1017 - 110);
    expect(openPnl(pos(s), 125)).toBe(15);
    expect(s.trades).toHaveLength(0);
    const done = apply(s, fill({ id: "d", side: -1, price: 100, fee: 1, time: 9 }));
    expect(pos(done)).toBeUndefined();
    expect(done.cash).toBe(1000 + 20 - 10 - 4);
    expect(done.trades).toMatchObject([{ id: "a", qty: 2, entry: 110, exit: 100, pnl: 6, closedAt: 9 }]);
    expect(totalsOf(done, "")).toMatchObject({ pnl: 6, closed: 1, wins: 1, gain: 6, loss: 0, fees: 4 });
  });

  it("turns a long into a short, sharing the fee between both", () => {
    const s = run([fill(), fill({ id: "b", side: -1, qty: 3, price: 110, fee: 3 })]);
    expect(s.cash).toBe(1000 + 10 - 3);
    expect(s.trades[0].pnl).toBe(9);
    expect(pos(s)).toMatchObject({ id: "b", side: -1, qty: 2, entry: 110, banked: -2 });
  });

  it("only reduces when asked, and charges only what was done", () => {
    const s = run([fill(), fill({ id: "b", side: -1, qty: 4, price: 100, fee: 4, reduce: true })]);
    expect(pos(s)).toBeUndefined();
    expect(s.cash).toBe(999);
    const none = emptyState(5);
    expect(apply(none, fill({ reduce: true }))).toBe(none);
  });

  it("keeps the books of each algo apart", () => {
    const s = run([fill(), fill({ id: "b", book: "algo", side: -1 })]);
    expect([pos(s).side, pos(s, "algo").side]).toEqual([1, -1]);
    expect(totalsOf(s).volume).toBe(200);
  });

  it("moves funding from longs to shorts", () => {
    const pay = { kind: "funding" as const, id: "f", time: 2, book: "", instrumentId: M, label: "", rate: 0.01, amount: -1 };
    const s = run([fill(), pay]);
    expect(s.cash).toBe(999);
    expect(pos(s).banked).toBe(-1);
    expect(totalsOf(s).funding).toBe(-1);
  });
});

suite("margin", () => {
  it("finds the liquidation price", () => {
    // Long 1 at 100 with 10x: margin 10. Without upkeep it is gone at 90, or at 110 for a short.
    const p = { side: 1 as const, qty: 1, entry: 100, margin: 10 };
    expect(liquidationPrice(p, 0)).toBeCloseTo(90);
    expect(liquidationPrice({ ...p, side: -1 }, 0)).toBeCloseTo(110);
    // With 0.5% upkeep: 100 - 10 + 0.005·P = P.
    expect(liquidationPrice(p, 0.005)).toBeCloseTo(90 / 0.995);
    expect(liquidationPrice({ ...p, margin: 100 }, 0.005)).toBeUndefined();
    // At 100x, 5% upkeep would be above the entry.
    expect(liquidationPrice({ ...p, margin: 1 }, 0.05)!).toBeLessThan(100);
  });

  it("loses the margin and nothing more", () => {
    const s = run([fill({ leverage: 10 })]);
    const r = tick(s, [], M, 50, 2, costly);
    expect(r.entries).toMatchObject([{ why: "liquidation", id: "a:exit", fee: 0 }]);
    expect(r.state.cash).toBe(990);
    expect(r.state.trades[0].pnl).toBe(-10);
  });

  it("refuses what the balance cannot carry, but always lets you out", () => {
    const i = { id: "a", time: 1, book: "", instrumentId: M, label: "", side: 1 as const, qty: 11, leverage: 1, ref: 100, why: "market" as const };
    expect(trade(emptyState(1000), i, free)).toBeNull();
    expect(trade(emptyState(1000), { ...i, leverage: 2 }, free)).not.toBeNull();
    const broke = run([fill({ qty: 10 })], 1000);
    expect(trade(broke, { ...i, id: "b", side: -1, qty: 10 }, costly)).not.toBeNull();
  });

  it("sizes the largest order that still fits", () => {
    for (const leverage of [1, 5, 50]) {
      const value = maxValue(1000, leverage, costly);
      const at = (v: number) => trade(emptyState(1000), { id: "a", time: 1, book: "", instrumentId: M, label: "", side: 1, qty: v / 100, leverage, ref: 100, why: "market" }, costly);
      expect(at(value * 0.9999)).not.toBeNull();
      expect(at(value * 1.001)).toBeNull();
    }
  });
});

suite("costs", () => {
  it("makes market orders worse and leaves resting ones alone", () => {
    const i = { id: "a", time: 1, book: "", instrumentId: M, label: "", qty: 2, leverage: 1, ref: 100, why: "market" as const };
    const buy = trade(emptyState(1000), { ...i, side: 1 }, costly)!;
    expect(buy.fill.price).toBeCloseTo(101);
    expect(buy.fill.fee).toBeCloseTo(0.202);
    expect(totalsOf(buy.state).slippage).toBeCloseTo(2);
    expect(trade(emptyState(1000), { ...i, side: -1 }, costly)!.fill.price).toBeCloseTo(99);
    const rest = trade(emptyState(1000), { ...i, side: 1, maker: true }, costly)!.fill;
    expect([rest.price, rest.fee]).toEqual([100, 200 * 0.0002]);
  });

  it("never pays more than a limit order allows", () => {
    const i = { id: "a", time: 1, book: "", instrumentId: M, label: "", side: 1 as const, qty: 1, leverage: 1, ref: 100, why: "limit" as const };
    expect(trade(emptyState(1000), { ...i, limit: 100.5 }, costly)!.fill.price).toBe(100.5);
    expect(trade(emptyState(1000), { ...i, limit: 105 }, costly)!.fill.price).toBeCloseTo(101);
  });

  it("rounds down to the exchange's step", () => {
    expect(roundQty(0.12399, 0.001)).toBe(0.123);
    expect(roundQty(0.3, 0.1)).toBe(0.3); // 0.3 / 0.1 is 2.9999999999999996
    expect(roundQty(0.0004, 0.001)).toBe(0);
    expect(roundQty(NaN, 1)).toBe(0);
    expect(roundQty(1000 / 101)).toBe(9.900990);
    expect(roundQty(2000 / 3) * 3).toBeLessThanOrEqual(2000);
  });
});

suite("prices", () => {
  it("fills limits at their price and stops at the market", () => {
    const s = emptyState(1000);
    expect(tick(s, [order()], M, 90.1, 2, costly).entries).toHaveLength(0);
    const limit = tick(s, [order()], M, 89, 2, costly);
    expect(limit.entries[0]).toMatchObject({ price: 90, id: "o:fill" });
    expect(limit.orders[0].status).toBe("filled");
    const stop = tick(s, [order({ type: "stop", price: 110 })], M, 111, 2, costly);
    expect((stop.entries[0] as Fill).price).toBeCloseTo(112.11);
    expect(tick(s, [order({ side: -1, type: "stop", price: 95 })], M, 96, 2, costly).orders).toHaveLength(0);
  });

  it("cancels an order that cannot trade and says why", () => {
    expect(tick(emptyState(10), [order()], M, 90, 2, free).orders[0]).toMatchObject({ status: "cancelled", note: "Not enough free balance" });
    expect(tick(emptyState(1000), [order({ reduce: true })], M, 90, 2, free).orders[0].note).toBe("No position to reduce");
  });

  it("closes at the stop or the target", () => {
    const s = run([fill({ sl: 95, tp: 110 })]);
    expect(tick(s, [], M, 100, 2, free).entries).toHaveLength(0);
    expect(tick(s, [], M, 94, 2, free).entries[0]).toMatchObject({ why: "stop-loss", price: 94 });
    expect(tick(s, [], M, 112, 2, free).entries[0]).toMatchObject({ why: "take-profit", price: 110 });
    const moved = apply(s, { kind: "levels", id: "l", time: 2, book: "", instrumentId: M, label: "", sl: 90 });
    expect(tick(moved, [], M, 94, 3, free).entries).toHaveLength(0);
    expect(tick(moved, [], M, 112, 3, free).entries).toHaveLength(0);
  });

  it("ignores other markets, other books and prices that are not numbers", () => {
    const s = run([fill({ sl: 95 })]);
    expect(tick(s, [], "other", 1, 2, free).entries).toHaveLength(0);
    expect(tick(s, [], M, 1, 2, free, (b) => b === "x").entries).toHaveLength(0);
    expect(tick(s, [], M, NaN, 2, free).entries).toHaveLength(0);
  });
});

suite("candles", () => {
  it("counts the stop when both were reached", () => {
    expect(walk(run([fill({ sl: 95, tp: 105 })]), [], M, bar(100, 106, 94, 105), free).entries).toMatchObject([{ why: "stop-loss", price: 95 }]);
    expect(walk(run([fill({ side: -1, sl: 105, tp: 95 })]), [], M, bar(100, 106, 94, 95), free).entries).toMatchObject([{ why: "stop-loss", price: 105 }]);
  });

  it("fills a gap at the open, not at the stop", () => {
    expect(walk(run([fill({ sl: 95 })]), [], M, bar(90, 92, 88, 91), free).entries[0]).toMatchObject({ price: 90 });
  });

  it("follows an order into a position and out again", () => {
    // Falls to 90 (buy), then rises to 100 (target) within one candle.
    const r = walk(emptyState(1000), [order({ tp: 98 })], M, bar(95, 100, 89, 99), free);
    expect(r.entries).toMatchObject([{ why: "limit", price: 90 }, { why: "take-profit", price: 98 }]);
    expect(r.state.cash).toBe(1008);
    expect(r.entries[1].time).toBeGreaterThan(r.entries[0].time);
  });

  it("reaches a stop before a liquidation further away", () => {
    const s = run([fill({ leverage: 10, sl: 95 })]);
    expect(walk(s, [], M, bar(100, 101, 80, 85), free).entries).toMatchObject([{ why: "stop-loss", price: 95 }]);
  });

  it("does nothing when nothing is reached", () => {
    expect(walk(run([fill({ sl: 50 })]), [order({ price: 40 })], M, bar(100, 110, 90, 100), free)).toMatchObject({ entries: [], orders: [] });
  });
});

suite("funding", () => {
  const account = newAccount("x", 1000, 0);
  const ledger = [fill({ time: 10 }), fill({ id: "s", book: "algo", side: -1, qty: 2, time: 25 }), fill({ id: "c", side: -1, time: 35 })];
  it("charges only what was held at each payment, once", () => {
    const pts = [5, 20, 30, 40].map((time) => ({ time, value: 0.01 }));
    const due = fundingDue(account, ledger, M, "", pts, () => 200);
    expect(due.map((f) => [f.time, f.book, f.amount])).toEqual([[20, "", -2], [30, "", -2], [30, "algo", 4], [40, "algo", 4]]);
    const all = addEntries(account, ledger, due);
    expect(fundingDue(account, all, M, "", pts, () => 200)).toEqual([]);
  });
  it("waits for a price", () => {
    expect(fundingDue(account, ledger, M, "", [{ time: 20, value: 0.01 }], () => undefined)).toEqual([]);
  });
});

suite("the ledger", () => {
  it("adds up old entries without changing the result", () => {
    const entries: Entry[] = Array.from({ length: 40 }, (_, i) => fill({ id: `e${i}`, time: Math.floor(i / 3), side: i % 4 < 2 ? 1 : -1, price: 100 + i, fee: 0.5 }));
    const before = newAccount("x", 5000, 0);
    const { account, ledger } = compact(before, entries, 20, 10);
    expect(ledger.length).toBeLessThanOrEqual(10);
    expect(ledger.every((e) => e.time > account.through)).toBe(true);
    const a = entries.reduce(apply, before.base), b = ledger.reduce(apply, account.base);
    expect(b.cash).toBeCloseTo(a.cash);
    expect(b.positions).toEqual(a.positions);
    expect(totalsOf(b)).toEqual(totalsOf(a));
    expect(addEntries(account, ledger, [entries[0]])).toBe(ledger); // a straggler that was already counted
    expect(parseAccount(JSON.parse(JSON.stringify(account)))).toEqual(account);
  });

  it("merges two devices the same way round", () => {
    const account = newAccount("x", 1000, 1);
    const a = { account, ledger: [fill(), fill({ id: "a:exit", side: -1, price: 94, time: 5 })] };
    const b = { account, ledger: [fill(), fill({ id: "a:exit", side: -1, price: 95, time: 4 }), fill({ id: "z", time: 6 })] };
    const ab = mergeAccounts(a, b), ba = mergeAccounts(b, a);
    expect(ab).toEqual(ba);
    expect(ab.ledger.map((e) => [e.id, e.time])).toEqual([["a", 1], ["a:exit", 4], ["z", 6]]);
  });

  it("lets a reset win over the old account", () => {
    const old = { account: newAccount("x", 1000, 1), ledger: [fill()] };
    const fresh = { account: newAccount("y", 500, 2), ledger: [] };
    expect(mergeAccounts(old, fresh)).toBe(fresh);
    expect(mergeAccounts(fresh, old)).toBe(fresh);
    expect(mergeAccounts({ account: null, ledger: [] }, old)).toBe(old);
  });

  it("merges orders and forgets old finished ones", () => {
    const day = 864e5;
    expect(mergeOrders([order()], [order({ status: "cancelled", updatedAt: 2 })], 3)[0].status).toBe("cancelled");
    expect(mergeOrders([order({ status: "filled" })], [order()], 3)[0].status).toBe("filled");
    expect(mergeOrders([order({ status: "filled" }), order({ id: "p" })], [], 8 * day).map((o) => o.id)).toEqual(["p"]);
  });

  it("lists what each line did to the balance", () => {
    const rows = rowsOf(newAccount("x", 1000, 0), [fill({ fee: 1 }), fill({ id: "b", side: -1, qty: 5, price: 110, fee: 5, reduce: true, time: 2 })]);
    expect(rows.map((r) => [r.qty, r.fee, r.pnl, r.cash])).toEqual([[1, 1, undefined, 999], [1, 1, 10, 1008]]);
  });
});

suite("checks", () => {
  it("wants a stop on the losing side and a target on the winning side", () => {
    expect(levelsProblem(1, 100, 95, 105)).toBe("");
    expect(levelsProblem(1, 100, 105)).toMatch(/below/);
    expect(levelsProblem(-1, 100, 95)).toMatch(/above/);
    expect(levelsProblem(-1, 100, undefined, 105)).toMatch(/below/);
    expect(levelsProblem(1, 100, NaN)).toMatch(/above zero/);
  });
  it("drops saved data it cannot read", () => {
    expect(parseConfig({ takerFee: 9, slippage: "x", notify: false })).toEqual({ ...DEFAULT_CONFIG, takerFee: 0.01, notify: false });
    expect(isEntry(fill())).toBe(true);
    expect(isEntry(fill({ why: "toString" as never }))).toBe(false);
    expect(isEntry({ ...fill(), qty: null })).toBe(false);
    expect(isOrder(order({ price: 0 }))).toBe(false);
    expect(parseAccount({ ...newAccount("x", 1, 1), base: { cash: "1" } })).toBeNull();
  });
});

suite("orders placed on the chart", () => {
  it("offers what can wait on each side of the price", () => {
    expect(waitingAt(90, 100)).toEqual([{ side: 1, type: "limit" }, { side: -1, type: "stop" }]);
    expect(waitingAt(110, 100)).toEqual([{ side: -1, type: "limit" }, { side: 1, type: "stop" }]);
    expect(waitingAt(100, 100)).toEqual([]);
  });
  it("refuses a price on the wrong side", () => {
    expect(waitProblem(1, "limit", 90, 100)).toBe("");
    expect(waitProblem(1, "limit", 110, 100)).toBe("A buy limit has to be below the price.");
    expect(waitProblem(-1, "limit", 90, 100)).toBe("A sell limit has to be above the price.");
    expect(waitProblem(1, "stop", 90, 100)).toBe("A buy stop has to be above the price.");
    expect(waitProblem(-1, "stop", 100, 100)).toBe("A sell stop has to be below the price.");
    expect(waitProblem(1, "limit", 0, 100)).toBe("Enter a price above zero.");
    expect(waitProblem(1, "limit", NaN, 100)).toBe("Enter a price above zero.");
  });
  it("reads settings saved before the chart buttons existed", () => {
    expect(parseConfig({ notify: false }).onChart).toBe(true);
    expect(parseConfig({ onChart: false }).onChart).toBe(false);
  });
});
