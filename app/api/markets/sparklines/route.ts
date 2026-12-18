import type { NextRequest } from "next/server";
import { backfillKlines } from "@/server/backfill/klines";
import { fail, json, parseRes } from "../_util";

export const runtime = "nodejs";

/** GET /api/markets/sparklines?ids=a,b,c&res=1h&limit=48 → { [id]: number[] closes } from the cached candle backfill. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const ids = (q.get("ids") ?? "").split(",").filter(Boolean).slice(0, 60);
  const res = parseRes(q.get("res"));
  if (!res) return fail(new Error("invalid res"), 400);
  const limit = Math.min(200, Math.max(10, Number(q.get("limit") ?? 48)));
  try {
    const out: Record<string, number[]> = {};
    const now = Date.now();
    // Bounded concurrency: venues rate-limit bursts.
    for (let i = 0; i < ids.length; i += 8) {
      await Promise.all(
        ids.slice(i, i + 8).map(async (id) => {
          try {
            const r = await backfillKlines(id, res, now + 3_600_000, limit);
            out[id] = r.data.map((c) => c.close);
          } catch {
            out[id] = [];
          }
        }),
      );
    }
    return json(out, 60);
  } catch (e) {
    return fail(e);
  }
}
