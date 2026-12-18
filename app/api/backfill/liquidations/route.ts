import { RESOLUTION_MS, type Resolution } from "@/core/types";
import { resolveInstrument } from "@/server/venues";
import { startLiquidations } from "@/server/backfill/liquidationStreams";
import { liquidationHistory } from "@/server/backfill/liquidations";

export const runtime = "nodejs";

/** USD notionals by position side. Absent buckets are unknown. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const id = q.get("instrument");
  const res = (q.get("res") ?? "1h") as Resolution;
  const end = Number(q.get("end") ?? Date.now() + 1);
  const start = q.has("start") ? Number(q.get("start")) : undefined;
  const limit = Number(q.get("limit") ?? 500);
  if (!id || !Object.hasOwn(RESOLUTION_MS, res) || !Number.isSafeInteger(end) || end <= 0 ||
    !Number.isSafeInteger(limit) || limit <= 0 || (start != null && (!Number.isSafeInteger(start) || start < 0 || start >= end))) {
    return Response.json({ error: "Invalid instrument or history window" }, { status: 400 });
  }
  try {
    const inst = await resolveInstrument(id);
    if (!inst) return Response.json({ error: "Unknown instrument" }, { status: 404 });
    startLiquidations();
    const body = await liquidationHistory(inst, res, end, limit, start);
    return Response.json(body, { headers: { "Cache-Control": "public, max-age=10" } });
  } catch {
    return Response.json({ error: "Liquidation feed unavailable" }, { status: 502 });
  }
}
