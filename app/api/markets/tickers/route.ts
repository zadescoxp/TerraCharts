import type { NextRequest } from "next/server";
import type { Venue } from "@/core/types";
import { allTickers, TICKER_VENUES } from "@/server/venues/tickers";
import { startSnapshots } from "@/server/venues/series";
import { fail, json } from "../_util";

export const runtime = "nodejs";

/** GET /api/markets/tickers[?venues=binance,bybit] → MarketTicker[] for every perp/future. */
export async function GET(req: NextRequest) {
  startSnapshots();
  const v = req.nextUrl.searchParams.get("venues");
  const venues = v ? (v.split(",").filter((x) => TICKER_VENUES.includes(x as Venue)) as Venue[]) : undefined;
  try {
    return json(await allTickers(venues), 3);
  } catch (e) {
    return fail(e);
  }
}
