import "server-only";
import { RESOLUTION_MS, type Instrument, type Resolution } from "../../core/types";
import { db } from "../db";
import { bucket, liquidationPrint, liquidationStore } from "./liquidationStore";

async function json(url: string) {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`liquidation feed HTTP ${r.status}`);
  return r.json();
}

const nativeGate = ["1d", "4h", "1h", "30m", "15m", "5m"] as const;

async function gateHistory(inst: Instrument, native: Resolution, start: number, end: number) {
  const store = liquidationStore(db());
  const step = RESOLUTION_MS[native];
  let cursor = Math.min(end, Date.now());
  for (let i = 0; i < 8 && cursor > start; i++) {
    const from = Math.max(start, Math.ceil(cursor / step) * step - 1000 * step);
    // Never trust the open bucket or the latest completed one while the venue settles.
    if (cursor <= Date.now() - step && store.bars(inst.id, step, from, cursor, step).length === Math.ceil((cursor - from) / step)) {
      cursor = from;
      continue;
    }
    const params = new URLSearchParams({
      contract: inst.venueSymbol, interval: native, from: String(Math.floor(from / 1000)),
      limit: String(Math.min(1000, Math.ceil((cursor - from) / step))),
    });
    const rows = await json(`https://api.gateio.ws/api/v4/futures/usdt/contract_stats?${params}`);
    if (!Array.isArray(rows)) throw new Error("Invalid Gate statistics");
    const points = rows.map((r) => ({
      time: Number(r.time) * 1000,
      long: Number(r.long_liq_usd_new ?? r.long_liq_usd ?? NaN),
      short: Number(r.short_liq_usd_new ?? r.short_liq_usd ?? NaN),
    })).filter(p => p.time >= from && p.time < cursor);
    if (!points.length) break;
    store.save(inst.id, step, points);
    cursor = from;
  }
}

async function okxHistory(inst: Instrument, start: number, end: number) {
  const store = liquidationStore(db());
  const query = new URLSearchParams({ instType: "SWAP", instFamily: inst.venueSymbol.replace(/-SWAP$/, ""), state: "filled", limit: "100" });
  let cursor = end;
  for (let page = 0; page < 6 && cursor > start; page++) {
    query.set("after", String(cursor));
    const response = await json(`https://www.okx.com/api/v5/public/liquidation-orders?${query}`);
    if (response.code !== "0") throw new Error("OKX liquidation history unavailable");
    const details: { ts: string; sz: string; bkPx: string; side: string }[] =
      response.data.find((r: { instId: string }) => r.instId === inst.venueSymbol)?.details ?? [];
    if (!details.length) break;
    const seen = new Map<string, number>();
    const prints = details.flatMap(r => {
      const key = [r.ts, r.side, r.sz, r.bkPx].join(":");
      const ordinal = seen.get(key) ?? 0;
      seen.set(key, ordinal + 1);
      const p = liquidationPrint("okx", Number(r.ts), r.side, Number(r.sz) * inst.contractSize!, Number(r.bkPx), ordinal);
      return p && p.time < cursor ? [p] : [];
    });
    store.save(inst.id, 0, prints);
    const next = Math.min(...details.map(r => Number(r.ts)));
    if (next >= cursor || details.length < 100) break;
    cursor = next;
  }
}

export async function liquidationHistory(inst: Instrument, res: Resolution, end: number, limit: number, since?: number) {
  const step = RESOLUTION_MS[res];
  end = Math.min(end, Date.now() + 1);
  const native = nativeGate.find(r => step % RESOLUTION_MS[r] === 0);
  const gate = inst.venue === "gate" && native;
  const okx = inst.venue === "okx" && inst.linear && !!inst.contractSize;
  const stream = inst.venue === "bybit" || inst.venue === "binance";
  const base = { instrumentId: inst.id, resolution: res, source: inst.venue };
  if (inst.kind !== "perp" || !(gate || okx || stream)) {
    return { ...base, unsupported: true, data: [], hasMore: false };
  }
  const period = gate ? RESOLUTION_MS[gate] : 0;
  const count = Math.min(since == null ? limit : 5000, gate ? Math.floor(8000 * period / step) : 5000);
  const start = Math.max(0, since ?? 0, bucket(end - 1, step) - step * (count - 1));
  const store = liquidationStore(db());
  let stale = false;
  try {
    if (gate) await gateHistory(inst, gate, start, end);
    if (okx) await okxHistory(inst, start, end);
  } catch (err) {
    if (!store.bars(inst.id, period, start, end, step).length) throw err;
    stale = true;
  }
  const data = store.bars(inst.id, period, start, end, step);
  const nativeCount = period && period !== step ? store.bars(inst.id, period, start, end, period).length : data.length;
  const older = stream && db().prepare("SELECT 1 FROM liquidations WHERE instrument=? AND period=0 AND time<? LIMIT 1")
    .get(inst.id, data[0]?.time ?? start);
  return { ...base, data, hasMore: stream ? !!older : data.length > 0 && start > 0,
    coverage: { method: gate ? "contract-stats" : okx ? "recent-orders" : "recorded-stream",
      partial: !gate || stale || nativeCount < Math.ceil((end - start) / period), stale } };
}
