import { NextResponse, type NextRequest } from "next/server";
import { RESOLUTION_MS, type Resolution } from "@/core/types";
import { METRIC_KEYS, type MetricKey } from "@/options/analytics";
import { dvolHistory, metricHistory, optionOhlc, optionTrades, realisedVol } from "@/server/options/history";
import { bybitTrades, startBybitOptionHistory } from "@/server/options/bybit";
import { ensureSnapshotter } from "@/server/options/snapshotter";

export const runtime = "nodejs";

/**
 * GET /api/options/history — every response is a BackfillResponse (oldest → newest).
 *
 *   kind=dvol    &base=BTC&res=1h|1d|12h|1m&end=&limit=      Deribit DVOL OHLC (vol points)
 *   kind=rv      &base=BTC&window=30&days=365                 realised vol (decimal)
 *   kind=ohlc    &instrument=deribit:option:BTC-...&res=1h    per-option OHLC (venue units)
 *                  Bybit returns partial coverage from observed executions only.
 *   kind=trades  &base=BTC&since=&end=&limit=&minPremium=     option prints, block flags
 *                  &venue=deribit (default) | bybit. Bybit has only the prints this server recorded.
 *   kind=metric  &base=BTC&key=atm30&res=1h&end=&limit=       snapshotted chain metrics
 */
export async function GET(req: NextRequest) {
  ensureSnapshotter();
  const q = req.nextUrl.searchParams;
  const kind = q.get("kind");
  const base = (q.get("base") ?? "BTC").toUpperCase();
  const res = (q.get("res") ?? "1h") as Resolution;
  const now = Date.now();
  const int = (k: string, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(q.get(k) ?? d) || d));
  if (!/^[A-Z0-9]{2,10}$/.test(base)) return NextResponse.json({ error: "bad base" }, { status: 400 });
  if (!Object.hasOwn(RESOLUTION_MS, res)) return NextResponse.json({ error: "bad res" }, { status: 400 });
  const end = Number(q.get("end") ?? now + RESOLUTION_MS[res]);
  if (!Number.isSafeInteger(end) || end <= 0) return NextResponse.json({ error: "bad end" }, { status: 400 });
  try {
    let body: unknown;
    let maxAge = 30;
    switch (kind) {
      case "dvol":
        body = await dvolHistory(base, res, end, int("limit", 720, 10, 5000));
        break;
      case "rv":
        body = await realisedVol(base, int("window", 30, 5, 180), int("days", 365, 30, 2000));
        maxAge = 600;
        break;
      case "ohlc": {
        const instrument = q.get("instrument");
        if (!instrument || !/^(deribit|binance|okx|bybit):option:[A-Za-z0-9_.-]{1,100}$/.test(instrument)) return NextResponse.json({ error: "instrument required" }, { status: 400 });
        if (instrument.startsWith("bybit:")) startBybitOptionHistory();
        body = await optionOhlc(instrument, res, end, int("limit", 500, 10, 5000));
        break;
      }
      case "trades": {
        const tEnd = Number(q.get("end") ?? now);
        const since = Number(q.get("since") ?? tEnd - 24 * 3600_000);
        const venue = q.get("venue") ?? "deribit";
        if (venue !== "deribit" && venue !== "bybit") return NextResponse.json({ error: "venue: deribit | bybit" }, { status: 400 });
        if (!Number.isSafeInteger(tEnd) || !Number.isSafeInteger(since) || since < 0 || since > tEnd) {
          return NextResponse.json({ error: "bad trade window" }, { status: 400 });
        }
        const load = venue === "bybit" ? bybitTrades : optionTrades;
        body = await load(base, tEnd, since, int("limit", 2000, 1, 10000), Number(q.get("minPremium") ?? 0) || 0);
        maxAge = venue === "bybit" ? 0 : 10;
        break;
      }
      case "metric": {
        const key = q.get("key") as MetricKey;
        if (!METRIC_KEYS.includes(key)) return NextResponse.json({ error: `key: ${METRIC_KEYS.join(",")}` }, { status: 400 });
        body = await metricHistory(base, key, res, end, int("limit", 720, 10, 10000));
        maxAge = 60;
        break;
      }
      default:
        return NextResponse.json({ error: "kind: dvol | rv | ohlc | trades | metric" }, { status: 400 });
    }
    return NextResponse.json(body, { headers: { "Cache-Control": `public, max-age=${maxAge}` } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
