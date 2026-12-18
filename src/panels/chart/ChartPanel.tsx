"use client";

import { useEffect, useRef, useState } from "react";
import { init, dispose, type Chart, type KLineData, type PeriodType } from "klinecharts";
import type { PanelProps } from "@/core/panels";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import type { BackfillResponse, Candle, Resolution } from "@/core/types";
import { useInstrument, loadInstruments } from "@/data/instruments";
import { subscribeKlines } from "@/data/live/klines";
import { ChannelDot, InstrumentButton, Seg, Toolbar } from "../common/PanelToolbar";
import { chartStyles } from "./theme";

export interface ChartParams {
  channel: LinkChannel;
  resolution: Resolution;
  indicators?: string[];
  [k: string]: unknown;
}

const QUICK_RES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;

const PERIOD: Record<Resolution, { type: PeriodType; span: number }> = {
  "1m": { type: "minute", span: 1 }, "3m": { type: "minute", span: 3 }, "5m": { type: "minute", span: 5 },
  "15m": { type: "minute", span: 15 }, "30m": { type: "minute", span: 30 }, "1h": { type: "hour", span: 1 },
  "2h": { type: "hour", span: 2 }, "4h": { type: "hour", span: 4 }, "6h": { type: "hour", span: 6 },
  "12h": { type: "hour", span: 12 }, "1d": { type: "day", span: 1 }, "1w": { type: "week", span: 1 },
};
const resOf = (p: { type: PeriodType; span: number }) =>
  (Object.entries(PERIOD).find(([, v]) => v.type === p.type && v.span === p.span)?.[0] ?? "1h") as Resolution;

const toK = (c: Candle): KLineData => ({
  timestamp: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, turnover: c.turnover,
});

async function fetchBars(instrumentId: string, res: Resolution, end?: number, limit = 800) {
  const qs = new URLSearchParams({ instrument: instrumentId, res, limit: String(limit) });
  if (end) qs.set("end", String(end));
  const r = await fetch(`/api/backfill/klines?${qs}`);
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()) as BackfillResponse<Candle>;
}

export default function ChartPanel({ params, updateParams, setTitle }: PanelProps<ChartParams>) {
  const channel = (params.channel ?? "terra") as LinkChannel;
  const res = (params.resolution ?? "1h") as Resolution;
  const instrumentId = useWorkspace((s) => s.channels[channel]);
  const inst = useInstrument(instrumentId);
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const [status, setStatus] = useState<string>("");

  useEffect(() => {
    loadInstruments().catch(() => setStatus("Could not load instruments"));
  }, []);

  // Create the chart once.
  useEffect(() => {
    if (!el.current) return;
    const node = el.current;
    dispose(node);
    const chart = init(node, { styles: chartStyles })!;
    chartRef.current = chart;
    chart.createIndicator("VOL");
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      dispose(node);
      chartRef.current = null;
    };
  }, []);

  // (Re)attach data loader when instrument or resolution changes.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !inst) return;
    setTitle(`${inst.base} · ${res}`);
    let unsub: (() => void) | null = null;
    chart.setDataLoader({
      getBars: async ({ type, timestamp, period, callback }) => {
        const r = resOf(period);
        try {
          if (type === "init") {
            setStatus("Backfilling…");
            const b = await fetchBars(inst.id, r);
            // KLineChart v10: "forward" = older bars (left edge), "backward" = newer.
            callback(b.data.map(toK), { forward: b.hasMore, backward: false });
            setStatus("");
          } else if (type === "forward" && timestamp) {
            const b = await fetchBars(inst.id, r, timestamp);
            callback(b.data.map(toK), { forward: b.hasMore && b.data.length > 0, backward: false });
          } else callback([], false);
        } catch (e) {
          setStatus(`Backfill failed: ${(e as Error).message.slice(0, 80)}`);
          callback([], false);
        }
      },
      subscribeBar: ({ period, callback }) => {
        unsub?.();
        unsub = subscribeKlines(inst, resOf(period), (c) => callback(toK(c)));
      },
      unsubscribeBar: () => {
        unsub?.();
        unsub = null;
      },
    });
    chart.setSymbol({ ticker: inst.id, pricePrecision: inst.pricePrecision, volumePrecision: 3 });
    chart.setPeriod(PERIOD[res]);
    return () => {
      unsub?.();
    };
  }, [inst, res, setTitle]);

  return (
    <div className="flex h-full flex-col">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <InstrumentButton channel={channel} inst={inst} kinds={["perp", "future"]} />
        <div className="mx-1 h-4 w-px bg-line" />
        <Seg value={res as (typeof QUICK_RES)[number]} options={QUICK_RES} onChange={(r) => updateParams({ resolution: r })} />
        {status && <span className="ml-auto pr-2 text-[11px] text-faint">{status}</span>}
      </Toolbar>
      <div ref={el} className="min-h-0 flex-1" />
    </div>
  );
}
