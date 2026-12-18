import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ cached: (_k: string, _ttl: number, load: () => unknown) => load() }));
const { ok, never } = vi.hoisted(() => ({
  ok: { bases: async () => ["BTC"], chain: async () => ({ quotes: [], index: 100 }) },
  never: () => new Promise<never>(() => {}),
}));
vi.mock("./deribit", () => ({ deribitBases: ok.bases, deribitChain: ok.chain }));
vi.mock("./binance", () => ({ binanceBases: ok.bases, binanceChain: ok.chain }));
vi.mock("./okx", () => ({ okxBases: ok.bases, okxChain: never }));
vi.mock("./bybit", () => ({ bybitBases: never, bybitChain: ok.chain }));

afterEach(() => vi.useRealTimers());

it("serves the other venues when some never answer", async () => {
  vi.useFakeTimers();
  const { getChain, VENUE_TIMEOUT_MS } = await import("./chain");
  const chain = getChain("BTC");
  await vi.advanceTimersByTimeAsync(VENUE_TIMEOUT_MS * 2);
  const { venues, spot } = await chain;
  expect(venues.deribit?.ok).toBe(true);
  expect(venues.binance?.ok).toBe(true);
  expect(venues.okx).toMatchObject({ ok: false, error: "okx did not answer within 6s" });
  expect(spot).toBe(100);
});
