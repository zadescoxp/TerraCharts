import Database from "better-sqlite3";
import { afterEach, beforeEach, expect, it } from "vitest";
import { bybitTradeHistory } from "./bybitTrades";

const symbol = "BTC-20DEC26-44000-P-USDT";
const hour = 3600000;
const print = (seq: number, time: number, price: number) => ({
  execId: String(seq), symbol, price: String(price), size: "2", time: String(time), seq: String(seq),
});
let db: Database.Database;
beforeEach(() => { db = new Database(":memory:"); });
afterEach(() => db.close());

it("retains overlapping observations, orders ties by sequence and leaves gaps", async () => {
  const load = (rows: ReturnType<typeof print>[]) => bybitTradeHistory(db, symbol, "1h", 5 * hour, 4, async () => rows);
  const overlap = print(10, hour, 7);
  await load([overlap, print(9, hour, 8)]);
  const r = await load([
    print(13, 5 * hour, 50), print(12, 4 * hour, 11), print(11, hour + 1, 10), overlap,
    { ...print(14, hour, 99), symbol: "ETH" }, print(15, hour, NaN),
  ]);
  expect(r.data).toEqual([
    { time: hour, open: 8, high: 10, low: 7, close: 10, volume: 6 },
    { time: 4 * hour, open: 11, high: 11, low: 11, close: 11, volume: 2 },
  ]);
  expect(r.coverage).toMatchObject({ partial: true, firstTrade: hour, lastTrade: 4 * hour, trades: 4 });
  expect(r.hasMore).toBe(false);
});

it("only serves cache on failure when prints are available in the requested window", async () => {
  const offline = async () => { throw new Error("offline"); };
  await expect(bybitTradeHistory(db, symbol, "1h", 4 * hour, 2, offline)).rejects.toThrow("offline");
  await bybitTradeHistory(db, symbol, "1h", 4 * hour, 4, async () => [print(1, hour, 10), print(2, 3 * hour, 12)]);
  const result = await bybitTradeHistory(db, symbol, "5m", 4 * hour, 12, offline);
  expect(result).toMatchObject({ hasMore: true, source: "cache", coverage: { trades: 1 } });
});
