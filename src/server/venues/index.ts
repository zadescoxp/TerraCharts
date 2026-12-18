import "server-only";
import type { Instrument, Venue } from "@/core/types";
import { cached } from "../db";
import { binance } from "./binance";
import { bybit } from "./bybit";
import { okx } from "./okx";
import { deribit } from "./deribit";
import type { VenueConnector } from "./types";

export const CONNECTORS: Partial<Record<Venue, VenueConnector>> = { binance, bybit, okx, deribit };

/** All futures + perp instruments across venues, cached 30 min (stale-on-error). */
export async function allInstruments(): Promise<Instrument[]> {
  const lists = await Promise.allSettled(
    Object.entries(CONNECTORS).map(([v, c]) => cached(`instruments:${v}`, 30 * 60_000, () => c!.listInstruments())),
  );
  return lists.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

export async function resolveInstrument(id: string): Promise<Instrument | undefined> {
  const [venue] = id.split(":");
  const c = CONNECTORS[venue as Venue];
  if (!c) return undefined;
  const list = await cached(`instruments:${venue}`, 30 * 60_000, () => c.listInstruments());
  return list.find((i) => i.id === id);
}
