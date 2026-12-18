import { NextResponse } from "next/server";
import { allInstruments } from "@/server/venues";

export const runtime = "nodejs";

/** GET /api/instruments → every futures and perp instrument across venues. */
export async function GET() {
  const list = await allInstruments();
  return NextResponse.json(list, {
    headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" },
  });
}
