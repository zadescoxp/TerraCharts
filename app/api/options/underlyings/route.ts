import { NextResponse } from "next/server";
import { getUnderlyings } from "@/server/options/chain";
import { ensureSnapshotter } from "@/server/options/snapshotter";

export const runtime = "nodejs";

/** GET /api/options/underlyings → UnderlyingInfo[] (bases with listed options and their venues). */
export async function GET() {
  ensureSnapshotter();
  try {
    return NextResponse.json(await getUnderlyings(), {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
