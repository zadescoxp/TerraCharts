import type { NextRequest } from "next/server";
import { backfillOpenInterest } from "@/server/venues/series";
import { fail, json, parseRes } from "../_util";

export const runtime = "nodejs";

/** GET /api/markets/oi?instrument=…&res=1h&end=<ms>&limit=500 → BackfillResponse<SeriesPoint> (USD notional). */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const instrument = q.get("instrument");
  const res = parseRes(q.get("res"));
  if (!instrument || !res) return fail(new Error("instrument and a valid res are required"), 400);
  const end = Number(q.get("end") ?? Date.now());
  const limit = Math.min(2000, Math.max(10, Number(q.get("limit") ?? 500)));
  try {
    return json(await backfillOpenInterest(instrument, res, end, limit), 30);
  } catch (e) {
    return fail(e);
  }
}
