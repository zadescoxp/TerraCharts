import "server-only";
import type { Instrument, Venue } from "@/core/types";
import { cached } from "../db";
import { withTimeout } from "../timeout";
import { binance } from "./binance";
import { bybit } from "./bybit";
import { okx } from "./okx";
import { deribit } from "./deribit";
import { hyperliquid } from "./hyperliquid";
import { bitget } from "./bitget";
import { gate } from "./gate";
import { enrich } from "./catalog";
import type { VenueConnector } from "./types";

export const CONNECTORS: Partial<Record<Venue, VenueConnector>> = { binance, bybit, okx, deribit, hyperliquid, bitget, gate };

/** Bump when enrichment rules or logos.json change so cached lists are rebuilt. */
const CATALOG_VERSION = 11;
const TTL = 30 * 60_000;
/** Connectors that enrich with venue hints themselves (a second pass would drop the hint). */
const SELF_ENRICHED = new Set<Venue>(["hyperliquid", "bitget", "gate"]);

declare global {
  var __terraInstruments: { v: number; at: number; list: Instrument[]; byId: Map<string, Instrument> } | undefined;
  var __terraInstrumentsPending: Promise<Instrument[]> | undefined;
}

export async function venueList(v: Venue, c: VenueConnector = CONNECTORS[v]!): Promise<Instrument[]> {
  // Connectors return raw lists; classification, names, logos and labels are applied here
  // (idempotent, so the new venues that already enrich are unaffected).
  return cached(`instruments:v${CATALOG_VERSION}:${v}`, TTL, async () => {
    const list = await withTimeout(c.listInstruments(), 25_000, v);
    return SELF_ENRICHED.has(v) ? list : list.map((i) => enrich(i));
  });
}

async function load(): Promise<Instrument[]> {
  const lists = await Promise.allSettled(Object.entries(CONNECTORS).map(([v, c]) => venueList(v as Venue, c!)));
  const list = lists.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  globalThis.__terraInstruments = { v: CATALOG_VERSION, at: Date.now(), list, byId: new Map(list.map((i) => [i.id, i])) };
  return list;
}

/** All futures + perp instruments across venues: in-memory, backed by a 30-min SQLite cache (stale-on-error). */
export async function allInstruments(): Promise<Instrument[]> {
  const mem = globalThis.__terraInstruments?.v === CATALOG_VERSION ? globalThis.__terraInstruments : undefined;
  if (mem && Date.now() - mem.at < TTL) return mem.list;
  if (!globalThis.__terraInstrumentsPending) {
    globalThis.__terraInstrumentsPending = load().finally(() => (globalThis.__terraInstrumentsPending = undefined));
  }
  // Serve stale while refreshing.
  if (mem) return mem.list;
  return globalThis.__terraInstrumentsPending;
}

export async function resolveInstrument(id: string): Promise<Instrument | undefined> {
  const mem = globalThis.__terraInstruments?.v === CATALOG_VERSION ? globalThis.__terraInstruments : undefined;
  const hit = mem?.byId.get(id);
  if (hit) return hit;
  const [venue] = id.split(":");
  const c = CONNECTORS[venue as Venue];
  if (!c) return undefined;
  const list = await venueList(venue as Venue, c);
  return list.find((i) => i.id === id);
}
