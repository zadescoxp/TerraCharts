import "server-only";
import { chainMetrics, METRIC_KEYS } from "@/options/analytics";
import { db } from "@/server/db";
import { getChain, getUnderlyings } from "./chain";
import { metricKey } from "./history";

/**
 * Venues keep no history for chain-level metrics (ATM IV by tenor, 25Δ RR /
 * butterfly, put/call ratios, GEX, zero-gamma, max pain), so we snapshot them
 * into the SQLite `series` table every 5 minutes while the server runs.
 *
 * Started by instrumentation.ts with a lazy fallback in the options routes.
 */
export const SNAPSHOT_INTERVAL_MS = 5 * 60_000;
const CORE_BASES = ["BTC", "ETH", "SOL", "XRP"];

declare global {
  var __terraOptSnap: { timer: ReturnType<typeof setInterval>; running: boolean; last: number } | undefined;
}

export async function snapshotOnce(now = Date.now()) {
  let bases = CORE_BASES;
  try {
    const u = await getUnderlyings();
    bases = [...new Set([...CORE_BASES, ...u.filter((x) => x.venues.length >= 2).map((x) => x.base)])];
  } catch {
    /* core bases only */
  }
  const t = Math.floor(now / SNAPSHOT_INTERVAL_MS) * SNAPSHOT_INTERVAL_MS;
  const ins = db().prepare("INSERT OR REPLACE INTO series (key, time, value) VALUES (?, ?, ?)");
  let written = 0;
  for (const base of bases) {
    try {
      const chain = await getChain(base);
      const m = chainMetrics(chain.quotes, now);
      if (!m) continue;
      if (Number.isFinite(chain.spot)) m.spot = chain.spot;
      db().transaction(() => {
        for (const k of METRIC_KEYS) {
          const v = m[k];
          if (Number.isFinite(v)) {
            ins.run(metricKey(base, k), t, v);
            written++;
          }
        }
      })();
    } catch (e) {
      console.warn(`[options-snapshot] ${base}: ${(e as Error).message}`);
    }
  }
  return written;
}

export function ensureSnapshotter() {
  if (globalThis.__terraOptSnap) return;
  const state = { running: false, last: 0, timer: undefined as unknown as ReturnType<typeof setInterval> };
  const tick = async () => {
    if (state.running) return;
    state.running = true;
    try {
      await snapshotOnce();
      state.last = Date.now();
    } catch (error) {
      console.warn("[options-snapshot]", error);
    } finally {
      state.running = false;
    }
  };
  state.timer = setInterval(tick, SNAPSHOT_INTERVAL_MS);
  state.timer.unref?.();
  globalThis.__terraOptSnap = state;
  // Writes are idempotent within each five-minute bucket.
  setTimeout(tick, 3000).unref?.();
}
