import { NextResponse } from "next/server";
import { VENUES } from "@/core/types";
import { allInstruments, venueList } from "@/server/venues";

export const runtime = "nodejs";

/** GET /api/instruments → every futures and perp instrument across venues. */
export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("venue");
  const venue = VENUES.find((v) => v === requested);
  if (requested !== null && !venue) return NextResponse.json({ error: "Unknown venue" }, { status: 400 });
  try {
    const list = venue ? await venueList(venue) : await allInstruments();
    return NextResponse.json(list, {
      headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" },
    });
  } catch (e) {
    console.warn(`[instruments] ${venue ?? "all"}:`, (e as Error).message);
    return NextResponse.json({ error: `${venue ?? "Market"} list unavailable` }, { status: 502 });
  }
}
