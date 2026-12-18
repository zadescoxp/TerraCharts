"use client";

import { useEffect, useMemo, useRef } from "react";
import { useLiveTickers, useTickers, useTickerSnapshot } from "@/data/live/tickers";
import { fmtPct, fmtPrice } from "@/panels/market-watch/shared";
import { scene } from "./scene";
import { MAX_BLOBS } from "./shader";

const MAJORS = ["BTC", "ETH", "SOL"].map((b) => `binance:perp:${b}USDT`);
const nameOf = (id: string) => id.split(":")[2].replace(/USDT$/, "").replace(/^1000+/, "");

/** Boxes around the hottest markets: the majors, plus today's biggest movers among heavily traded ones. */
export default function HotMarkets() {
  useTickerSnapshot();
  const byId = useTickers((s) => s.byId);
  const ready = useTickers((s) => s.snapshotAt > 0);
  // Chosen once, so boxes do not swap under the cursor.
  const ids = useMemo(() => {
    if (!ready) return [];
    const all = Object.values(useTickers.getState().byId).filter((t) => /^binance:perp:[A-Z0-9]+USDT$/.test(t.instrumentId) && t.change24h !== undefined);
    const movers = all
      .filter((t) => !MAJORS.includes(t.instrumentId))
      .sort((a, b) => (b.volume24h ?? 0) - (a.volume24h ?? 0))
      .slice(0, 30)
      .sort((a, b) => Math.abs(b.change24h!) - Math.abs(a.change24h!));
    return [...MAJORS, ...movers.map((t) => t.instrumentId)].slice(0, MAX_BLOBS);
  }, [ready]);
  useLiveTickers(ids);

  const boxes = useRef<(HTMLDivElement | null)[]>([]);
  const wires = useRef<SVGPathElement>(null);
  useEffect(() => {
    scene.markets = ids.map((id, i) => ({ name: nameOf(id), change: byId[id]?.change24h ?? 0, box: boxes.current[i]! }));
  }, [ids, byId]);
  useEffect(() => {
    scene.wires = wires.current;
    return () => {
      scene.wires = null;
      scene.markets = [];
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 select-none overflow-hidden">
      <svg className="absolute inset-0 h-full w-full"><path ref={wires} fill="none" stroke="#fff" strokeOpacity="0.7" /></svg>
      {ids.map((id, i) => (
        <div key={id} ref={(el) => { boxes.current[i] = el; }} className="landing-box" style={{ opacity: 0 }}>
          <span>{nameOf(id)}</span>
          <span>{fmtPct(byId[id]?.change24h)}</span>
          <span>{fmtPrice(byId[id]?.last)}</span>
        </div>
      ))}
    </div>
  );
}
