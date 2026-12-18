import { NextResponse, type NextRequest } from "next/server";
import { getChain, parseVenues } from "@/server/options/chain";
import { ensureSnapshotter } from "@/server/options/snapshotter";

export const runtime = "nodejs";

/** GET /api/options/chain?base=BTC&venues=deribit,bybit,okx,binance → OptionChainResponse */
export async function GET(req: NextRequest) {
  ensureSnapshotter();
  const q = req.nextUrl.searchParams;
  const base = (q.get("base") ?? "BTC").toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(base)) return NextResponse.json({ error: "bad base" }, { status: 400 });
  try {
    const body = await getChain(base, parseVenues(q.get("venues")));
    const anyOk = Object.values(body.venues).some((v) => v?.ok);
    // Round floats to 6 significant digits: halves the payload, no visible loss.
    const json = JSON.stringify(body, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v));
    return new NextResponse(json, {
      status: anyOk || !Object.keys(body.venues).length ? 200 : 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3, stale-while-revalidate=10" },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
