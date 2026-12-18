import { NextResponse } from "next/server";
import { RESOLUTION_MS, type Resolution } from "@/core/types";

export function parseRes(v: string | null, def: Resolution = "1h"): Resolution | null {
  const r = (v ?? def) as Resolution;
  return r in RESOLUTION_MS ? r : null;
}

export function json(body: unknown, maxAge = 5) {
  return NextResponse.json(body, {
    headers: { "Cache-Control": `public, max-age=${maxAge}, stale-while-revalidate=${maxAge * 6}` },
  });
}

export function fail(e: unknown, status = 502) {
  return NextResponse.json({ error: (e as Error).message ?? String(e) }, { status });
}
