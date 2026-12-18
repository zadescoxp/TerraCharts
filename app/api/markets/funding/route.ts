import type { NextRequest } from "next/server";
import { backfillFunding } from "@/server/venues/series";
import { fail, json } from "../_util";

export const runtime = "nodejs";

/** GET /api/markets/funding?instrument=binance:perp:BTCUSDT&end=<ms>&limit=300 → BackfillResponse<SeriesPoint> (rate per interval). */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const instrument = q.get("instrument");
  if (!instrument) return fail(new Error("instrument is required"), 400);
  const end = Number(q.get("end") ?? Date.now());
  const limit = Math.min(2000, Math.max(10, Number(q.get("limit") ?? 300)));
  try {
    return json(await backfillFunding(instrument, end, limit), 30);
  } catch (e) {
    return fail(e);
  }
}
