import type { NextRequest } from "next/server";
import { allInstruments } from "@/server/venues";
import { allTickers } from "@/server/venues/tickers";
import { fail, json } from "../_util";

export const runtime = "nodejs";

export interface TermPoint {
  instrumentId: string;
  venue: string;
  label: string;
  linear: boolean;
  expiry: number;
  days: number;
  price: number;
  reference: number;
  /** Simple basis (F/P − 1) and annualised. */
  basis: number;
  annualised: number;
  openInterest?: number;
  volume24h?: number;
}

/** GET /api/markets/term?base=BTC → dated futures of one underlying with annualised basis vs each venue's perp (or index). */
export async function GET(req: NextRequest) {
  const base = req.nextUrl.searchParams.get("base")?.toUpperCase();
  if (!base) return fail(new Error("base is required"), 400);
  try {
    const [insts, ticks] = await Promise.all([allInstruments(), allTickers()]);
    const t = new Map(ticks.map((x) => [x.instrumentId, x]));
    const now = Date.now();
    const mine = insts.filter((i) => i.base === base);
    const perpPx = (venue: string, linear: boolean) => {
      const p = mine.find((i) => i.venue === venue && i.kind === "perp" && i.linear === linear) ?? mine.find((i) => i.venue === venue && i.kind === "perp");
      const tk = p && t.get(p.id);
      return tk ? (tk.index ?? tk.mark ?? tk.last) : undefined;
    };
    const anyIndex = ticks.find((x) => x.instrumentId === `binance:perp:${base}USDT`)?.index;
    const out: TermPoint[] = [];
    for (const i of mine) {
      if (i.kind !== "future" || !i.expiry || i.expiry <= now) continue;
      const tk = t.get(i.id);
      if (!tk) continue;
      const price = tk.mark ?? tk.last;
      const reference = tk.index ?? perpPx(i.venue, i.linear) ?? anyIndex;
      if (!reference || !price) continue;
      const days = (i.expiry - now) / 86_400_000;
      if (days < 1) continue; // annualising the last hours is noise
      const basis = price / reference - 1;
      out.push({
        instrumentId: i.id, venue: i.venue, label: i.label, linear: i.linear, expiry: i.expiry, days, price, reference, basis,
        annualised: basis * (365 / days),
        openInterest: tk.openInterest, volume24h: tk.volume24h,
      });
    }
    out.sort((a, b) => a.expiry - b.expiry);
    return json({ base, points: out, time: now }, 10);
  } catch (e) {
    return fail(e);
  }
}
