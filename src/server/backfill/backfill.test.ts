import Database from "better-sqlite3";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { backfillKlines } from "./klines";
import { backfillSeries } from "./series";

const venue = vi.hoisted(() => ({
  maxKlines: 100,
  fetchKlines: vi.fn(),
  fetchOpenInterest: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../venues", () => ({
  CONNECTORS: { bybit: venue, gate: venue, deribit: venue, bitget: venue, hyperliquid: venue },
  resolveInstrument: (id: string) => ({ id, venue: id.split(":")[0], kind: "perp" }),
}));
vi.mock("../db", () => ({ db: () => cache }));

const id = "bybit:perp:BTCUSDT";
const hour = 3_600_000;
const candle = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 });
let cache: Database.Database;

beforeEach(() => {
  cache = new Database(":memory:");
  cache.exec(`
    CREATE TABLE candles(instrument, res, time, open, high, low, close, volume, turnover, PRIMARY KEY(instrument,res,time));
    CREATE TABLE series(key, time, value, PRIMARY KEY(key,time));
    CREATE TABLE kv(key PRIMARY KEY, value, updated);
  `);
});
afterEach(() => {
  cache.close();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("repairs a single missing cached bar across short, descending and overlapping pages", async () => {
  const bars = Array.from({ length: 100 }, (_, i) => candle(i * hour));
  venue.fetchKlines.mockResolvedValueOnce(bars);
  await backfillKlines(id, "1h", 100 * hour, 100);
  cache.prepare("DELETE FROM candles WHERE time=?").run(8 * hour);
  venue.fetchKlines.mockResolvedValueOnce(bars.slice(90).reverse()).mockResolvedValueOnce(bars.slice(0, 91));
  const result = await backfillKlines(id, "1h", 100 * hour, 100);
  expect(result.data).toEqual(bars);
  expect((await backfillKlines(id, "1h", 100 * hour, 100)).source).toBe("cache");
});

it("keeps cached history when the venue only serves the current week", async () => {
  const monday = Date.UTC(2025, 0, 6);
  const week = 168 * hour;
  vi.spyOn(Date, "now").mockReturnValue(monday + 100 * hour);
  venue.fetchKlines.mockResolvedValueOnce([candle(monday - week)]);
  await backfillKlines(id, "1w", monday, 1);
  venue.fetchKlines.mockResolvedValueOnce([candle(monday)]).mockResolvedValueOnce([]);
  const result = await backfillKlines(id, "1w", Date.now(), 2);
  expect(result.data.map((c) => c.time)).toEqual([monday - week, monday]);
  expect(cache.prepare("SELECT time FROM candles").all()).toEqual([{ time: monday - week }]);
});

it("isolates chart OI from USD market history and retries an empty first response", async () => {
  const query = { kind: "oi", instrumentId: id, res: "1h", start: hour, end: 2 * hour } as const;
  cache.prepare("INSERT INTO series VALUES (?, ?, ?)").run(`oi:${id}:1h`, hour, 100000);
  const points = [{ time: hour, value: 1 }];
  venue.fetchOpenInterest.mockResolvedValueOnce([]).mockResolvedValueOnce(points);
  expect((await backfillSeries(query)).data).toEqual([]);
  expect((await backfillSeries(query)).data).toEqual(points);
  expect((await backfillSeries(query)).source).toBe("cache");
});

it.each([
  ["gate", "3m", "1m", 60_000, 3],
  ["gate", "2h", "1h", hour, 2],
  ["gate", "6h", "1h", hour, 6],
  ["gate", "12h", "4h", hour * 4, 3],
  ["hyperliquid", "6h", "2h", hour * 2, 3],
  ["bitget", "2h", "1h", hour, 2],
  ["deribit", "4h", "2h", hour * 2, 2],
  ["deribit", "1w", "1d", hour * 24, 7],
] as const)("aggregates %s %s from native %s bars and ignores aliased cache", async (name, res, native, unit, count) => {
  const instrument = name + ":perp:BTC";
  const time = Date.UTC(2025, 0, 6, res === "1w" ? 8 : 0);
  const end = time + count * unit;
  cache.prepare("INSERT INTO candles VALUES (?, ?, ?, 99, 99, 99, 99, 99, 99)").run(instrument, res, time);
  const bars = Array.from({ length: count }, (_, i) => ({
    ...candle(time + unit * i), high: 20 - i, low: -i, close: i + 1, turnover: 5,
  }));
  venue.fetchKlines.mockResolvedValueOnce(bars);
  const result = await backfillKlines(instrument, res, end, 1);
  expect(venue.fetchKlines).toHaveBeenCalledWith(expect.anything(), native, end, count);
  expect(result.data).toEqual([{ time, open: 1, high: 20, low: 1 - count, close: count, volume: count, turnover: count * 5 }]);
  expect((await backfillKlines(instrument, res, end, 1)).source).toBe("cache");
});

it("includes the live partial candle but omits closed groups with missing constituents", async () => {
  vi.spyOn(Date, "now").mockReturnValue(7 * hour);
  venue.fetchKlines.mockResolvedValueOnce([0, 2, 3, 4, 5, 6, 7].map((i) => candle(i * hour))).mockResolvedValueOnce([]);
  const result = await backfillKlines("gate:perp:BTC", "6h", Date.now() + hour, 2);
  expect(result.data).toEqual([{ ...candle(6 * hour), volume: 2 }]);
});
