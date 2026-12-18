import { db } from "@/server/db";
import { tickerHealth } from "@/server/venues/tickers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/health → database and per-venue price feed state. 503 when the database is unusable. */
export function GET() {
  let database = true;
  try {
    db().prepare("SELECT 1 FROM kv LIMIT 1").get();
  } catch (e) {
    database = false;
    console.error("[health] database:", (e as Error).message);
  }
  return Response.json(
    { ok: database, database, time: Date.now(), venues: tickerHealth() },
    { status: database ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
