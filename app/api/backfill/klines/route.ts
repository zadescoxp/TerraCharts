import { NextResponse, type NextRequest } from "next/server";
import { RESOLUTION_MS, type Resolution } from "@/core/types";
import { backfillKlines } from "@/server/backfill/klines";

export const runtime = "nodejs";

/** GET /api/backfill/klines?instrument=binance:perp:BTCUSDT&res=1h&end=<ms>&limit=500 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const instrument = q.get("instrument");
  const res = (q.get("res") ?? "1h") as Resolution;
  if (!instrument || !(res in RESOLUTION_MS)) {
    return NextResponse.json({ error: "instrument and a valid res are required" }, { status: 400 });
  }
  const end = Number(q.get("end") ?? Date.now() + RESOLUTION_MS[res]);
  const limit = Math.min(5000, Math.max(10, Number(q.get("limit") ?? 500)));
  try {
    const body = await backfillKlines(instrument, res, end, limit);
    return NextResponse.json(body, {
      headers: { "Cache-Control": "public, max-age=5, stale-while-revalidate=30" },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
