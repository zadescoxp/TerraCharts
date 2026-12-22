import type { BackfillResponse, Candle, Resolution, SeriesPoint } from "@/core/types";
import { RESOLUTION_MS } from "@/core/types";

const PAGE = 5000;

async function get<T>(url: string, signal?: AbortSignal): Promise<BackfillResponse<T>> {
  const r = await fetch(url, { signal });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? "The exchange did not answer");
  return body;
}

/** The latest `count` candles, oldest first. Fewer when the market is younger than that. The last one is still open. */
export async function fetchBars(instrumentId: string, res: Resolution, count: number, end?: number, signal?: AbortSignal): Promise<Candle[]> {
  let bars: Candle[] = [];
  while (bars.length < count) {
    const before = bars[0]?.time ?? end;
    const page = await get<Candle>(
      `/api/backfill/klines?instrument=${encodeURIComponent(instrumentId)}&res=${res}&limit=${Math.min(PAGE, count - bars.length)}${before ? `&end=${before}` : ""}`,
      signal,
    );
    const older = page.data.filter((b) => !bars.length || b.time < bars[0].time);
    bars = [...older, ...bars];
    if (!older.length || !page.hasMore) break;
  }
  return bars.slice(-count);
}

/** Funding payments since `from`, as the fraction paid at each time. */
export async function fetchFunding(instrumentId: string, from: number, now: number, signal?: AbortSignal): Promise<SeriesPoint[]> {
  const limit = Math.min(2000, Math.max(10, Math.ceil((now - from) / RESOLUTION_MS["1h"]) + 3));
  const { data } = await get<SeriesPoint>(`/api/markets/funding?instrument=${encodeURIComponent(instrumentId)}&limit=${limit}`, signal);
  // Deribit quotes an 8 hour rate for every hour.
  const share = instrumentId.startsWith("deribit:") ? 1 / 8 : 1;
  return data.filter((p) => p.time >= from && p.time <= now).map((p) => ({ time: p.time, value: p.value * share }));
}
