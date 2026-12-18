import Database from "better-sqlite3";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Instrument } from "../../core/types";
import { liquidationPrint, liquidationStore } from "./liquidationStore";
import { liquidationHistory } from "./liquidations";

vi.mock("server-only", () => ({}));
vi.mock("../db", () => ({ db: () => db }));
let db: Database.Database;
const hour = 3600000;
const request = vi.fn();
const gate = { id: "gate:perp:BTC_USDT", kind: "perp", venue: "gate", venueSymbol: "BTC_USDT" } as Instrument;

beforeEach(() => {
  db = new Database(":memory:");
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  request.mockReset();
});

it("distinguishes position side from execution side, keeping repeated fills but rejecting replays", async () => {
  const inst = { ...gate, venue: "bybit", id: "bybit:perp:BTCUSDT" } as Instrument;
  const store = liquidationStore(db);
  const prints = [
    liquidationPrint("bybit", hour, "Buy", 2, 30)!,
    liquidationPrint("bybit", hour, "Buy", 2, 30, 1)!,
    liquidationPrint("bybit", hour + 8, "Sell", 5, 20)!,
    liquidationPrint("bybit", 3 * hour, "Buy", 4, 30)!,
    liquidationPrint("bybit", 4 * hour, "Buy", 1, 30)!,
  ];
  store.save(inst.id, 0, prints);
  store.save(inst.id, 0, prints);
  const result = await liquidationHistory(inst, "1h", 4 * hour, 3);
  expect(result.data).toEqual([{ time: hour, long: 120, short: 100 }, { time: 3 * hour, long: 120, short: 0 }]);
  expect(result).toMatchObject({ coverage: { partial: true } });
  expect(liquidationPrint("binance", hour, "SELL", 2, 30)?.long).toBe(60);
  expect(liquidationPrint("binance", hour, "BUY", 1, NaN)).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("pages Gate statistics, aggregates only matching intervals and falls back to stored history", async () => {
  const row = (h: number) => ({ time: h * 3600, long_liq_usd: 1, short_liq_usd: 2 });
  request.mockResolvedValueOnce(Response.json([row(1002),row(1003),row(1004)]))
    .mockResolvedValueOnce(Response.json([row(2),row(3)]));
  const r = await liquidationHistory(gate, "2h", 1004 * hour, 501);
  expect(r.data).toEqual([{ time: 2 * hour, long: 2, short: 4 }, { time: 1002 * hour, long: 2, short: 4 }]);
  expect(request).toHaveBeenCalledTimes(2);
  request.mockRejectedValueOnce(new Error("offline"));
  const cached = await liquidationHistory(gate, "2h", 1004 * hour, 501);
  expect(cached.data).toEqual(r.data);
  expect(cached).toMatchObject({ coverage: { stale: true } });
  expect(await liquidationHistory(gate, "1m", 1004 * hour, 100)).toMatchObject({ unsupported: true, data: [] });
});

it("converts OKX contract sizes into USD and ignores other symbols", async () => {
  const inst = { id: "okx:perp:BTC-USDT-SWAP", venueSymbol: "BTC-USDT-SWAP", venue: "okx",
    kind: "perp", linear: true, contractSize: 0.01 } as Instrument;
  const details = [{ ts: String(hour), bkPx: "50000", sz: "3", side: "sell" }];
  request.mockResolvedValue(Response.json({ code: "0", data: [
    { instId: "ETH-USDT-SWAP", details: [] }, { instId: inst.venueSymbol, details },
  ] }));
  const r = await liquidationHistory(inst, "1h", 2 * hour, 1);
  expect(r.data).toEqual([{time: hour, long: 1500, short: 0}]);
});
