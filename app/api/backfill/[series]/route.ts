import { NextResponse, type NextRequest } from "next/server";
import { RESOLUTION_MS, type Resolution } from "@/core/types";
import { backfillSeries, SERIES_KINDS, type SeriesKind } from "@/server/backfill/series";

export const runtime = "nodejs";

/**
 * Derivatives series backfill for the chart's crypto indicators.
 *
 *   GET /api/backfill/oi?instrument=binance:perp:BTCUSDT&res=1h&end=<ms>&start=<ms>
 *   GET /api/backfill/{oi|funding|lsr|index|premium|taker}?instrument=…&res=…&end=…&limit=…
 *
 * Returns BackfillResponse<SeriesPoint> (oldest → newest). `hasMore` says older
 * history exists; page back with `end=data[0].time`. `unsupported: true` means
 * the venue has no such history for this instrument.
 * (`/api/backfill/klines` is a static sibling route and takes precedence.)
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ series: string }> }) {
  const { series } = await ctx.params;
  if (!(SERIES_KINDS as readonly string[]).includes(series)) {
    return NextResponse.json({ error: `unknown series ${series}; one of ${SERIES_KINDS.join(", ")}` }, { status: 404 });
  }
  const q = req.nextUrl.searchParams;
  const instrument = q.get("instrument");
  const res = (q.get("res") ?? "1h") as Resolution;
  if (!instrument || !Object.hasOwn(RESOLUTION_MS, res)) {
    return NextResponse.json({ error: "instrument and a valid res are required" }, { status: 400 });
  }
  const end = Number(q.get("end") ?? Date.now() + RESOLUTION_MS[res]);
  const start = q.has("start") ? Number(q.get("start")) : undefined;
  const requested = Number(q.get("limit") ?? 500);
  if (
    !Number.isSafeInteger(end) || end <= 0 ||
    !Number.isSafeInteger(requested) || requested <= 0 ||
    (start != null && (!Number.isSafeInteger(start) || start < 0 || start >= end))
  ) {
    return NextResponse.json({ error: "invalid history window or limit" }, { status: 400 });
  }
  const limit = Math.min(5000, requested);
  try {
    const body = await backfillSeries({ kind: series as SeriesKind, instrumentId: instrument, res, end, start, limit });
    return NextResponse.json(body, {
      headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=60" },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
