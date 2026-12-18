import type { NextRequest } from "next/server";
import type { Venue } from "@/core/types";
import { aggregateOpenInterest } from "@/server/venues/series";
import { fail, json, parseRes } from "../../_util";

export const runtime = "nodejs";

/**
 * GET /api/markets/oi/aggregate?base=BTC&res=1h&limit=500[&venues=binance,okx]
 * → BackfillResponse<SeriesPoint> of summed perp OI (USD) + `legs` per instrument + `current`.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const base = q.get("base")?.toUpperCase();
  const res = parseRes(q.get("res"));
  if (!base || !res) return fail(new Error("base and a valid res are required"), 400);
  const end = Number(q.get("end") ?? Date.now());
  const limit = Math.min(1000, Math.max(10, Number(q.get("limit") ?? 300)));
  const venues = q.get("venues")?.split(",") as Venue[] | undefined;
  try {
    return json(await aggregateOpenInterest(base, res, end, limit, venues), 30);
  } catch (e) {
    return fail(e);
  }
}
