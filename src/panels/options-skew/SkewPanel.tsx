"use client";

import { useEffect, useMemo } from "react";
import type { PanelProps } from "@/core/panels";
import { primaryVenue, termStructure } from "@/options/analytics";
import { useNow, useQuotes } from "@/options/client/data";
import { useChainMetrics, useMetricHistory } from "@/options/client/history";
import { C, fmtDate, fmtExpiry, fmtVolPts, VENUE_LABEL } from "@/options/format";
import { Plot } from "@/options/ui/Plot";
import { LiveBadge, MiniSeg, OptionsToolbar, PanelState, Stat, StatRow, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface SkewParams extends OptionsParams {
  tenor?: "7" | "30" | "60" | "90";
  range?: "1D" | "7D" | "30D" | "90D";
}

const RANGE = { "1D": { res: "5m", limit: 288 }, "7D": { res: "1h", limit: 168 }, "30D": { res: "1h", limit: 720 }, "90D": { res: "1d", limit: 90 } } as const;
const pts = (v: number) => fmtVolPts(v, 1);

export default function SkewPanel(props: PanelProps<SkewParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh } = useQuotes(panel.base, panel.venues);
  const tenor = params.tenor ?? "30";
  const range = params.range ?? "1D";
  const r = RANGE[range];
  const m = useChainMetrics(quotes);
  const rrKey = `rr25_${tenor}` as const;
  const bfKey = `bf25_${tenor}` as const;
  const rr = useMetricHistory(panel.base, rrKey, r.res, r.limit, m?.[rrKey]);
  const bf = useMetricHistory(panel.base, bfKey, r.res, r.limit, m?.[bfKey]);

  useEffect(() => setTitle(`${panel.base} Skew`), [panel.base, setTitle]);

  const pv = useMemo(() => primaryVenue(quotes), [quotes]);
  const term = useMemo(() => termStructure(quotes.filter((q) => q.venue === pv)).filter((p) => Number.isFinite(p.rr25)), [quotes, pv]);
  const now = useNow(60_000);
  const from = now - r.limit * (r.res === "5m" ? 300_000 : r.res === "1h" ? 3600_000 : 864e5);
  const firstSnap = rr.data[0]?.time;
  // While snapshot history is shorter than the range, fit the window to it.
  const histFrom = firstSnap && firstSnap > from ? Math.max(from, firstSnap - Math.max((now - firstSnap) * 0.08, 15 * 60_000)) : from;
  const sparse = rr.data.length < 60;

  return (
    <div className="flex h-full flex-col">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={tenor} options={["7", "30", "60", "90"] as const} onChange={(t) => updateParams({ tenor: t })} labels={{ 7: "7d", 30: "30d", 60: "60d", 90: "90d" }} />
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <StatRow>
        <Stat label={`25Δ RR ${tenor}d`} value={pts(m?.[rrKey] ?? NaN)} tone={(m?.[rrKey] ?? 0) >= 0 ? "up" : "down"} title="IV(25Δ call) − IV(25Δ put), vol points. Negative = puts bid" />
        <Stat label={`25Δ BF ${tenor}d`} value={pts(m?.[bfKey] ?? NaN)} title="½(IV25c + IV25p) − ATM, vol points: wing richness" />
        <Stat label="RR 7d" value={pts(m?.rr25_7 ?? NaN)} tone="muted" />
        <Stat label="RR 90d" value={pts(m?.rr25_90 ?? NaN)} tone="muted" />
        <Stat label="IV source" value={pv ? VENUE_LABEL[pv] : "–"} tone="muted" title="Smile metrics use the venue with the most open interest" />
      </StatRow>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-7 shrink-0 items-center gap-2 px-2 text-[11px] text-muted">
          <span>Constant-maturity {tenor}d history</span>
          {firstSnap && <span className="text-faint">· snapshots since {fmtDate(firstSnap, true)}</span>}
          <div className="ml-auto">
            <MiniSeg value={range} options={["1D", "7D", "30D", "90D"] as const} onChange={(v) => updateParams({ range: v })} />
          </div>
        </div>
        <div className="min-h-0 flex-1 p-1">
          <PanelState loading={rr.loading && !rr.data.length} error={rr.error} empty={!rr.data.length && !bf.data.length} emptyText="Skew history accrues from server snapshots every 5 minutes">
            <Plot
              xType="time"
              resetKey={`${panel.base}-${range}-${tenor}`}
              xDomain={[histFrom, now]}
              series={[
                { id: "rr", label: "25Δ risk reversal", color: C.terra, data: rr.data.map((p) => ({ x: p.time, y: p.value })), width: 1.8, points: sparse },
                { id: "bf", label: "25Δ butterfly", color: C.violet, data: bf.data.map((p) => ({ x: p.time, y: p.value })), width: 1.5, points: sparse },
              ]}
              hLines={[{ value: 0, color: C.lineStrong }]}
              yFormat={pts}
              xFormat={(v) => fmtDate(v, true)}
            />
          </PanelState>
        </div>
        <div className="flex h-7 shrink-0 items-center border-t border-line px-2 text-[11px] text-muted">Skew term structure (now)</div>
        <div className="min-h-0 flex-1 p-1">
          <PanelState loading={loading && !data} error={error} empty={!term.length}>
            <Plot
              static
              series={[
                { id: "rr", label: "25Δ RR", type: "bar", color: C.terra, colorOf: (p) => (p.y >= 0 ? C.up : C.down), data: term.map((p, i) => ({ x: i, y: p.rr25 })) },
                { id: "bf", label: "25Δ BF", color: C.violet, data: term.map((p, i) => ({ x: i, y: p.bf25 })), width: 1.5, points: true },
              ]}
              yFormat={pts}
              xFormat={(i) => (term[Math.round(i)] && Math.abs(i - Math.round(i)) < 0.01 ? fmtExpiry(term[Math.round(i)].expiry) : "")}
            />
          </PanelState>
        </div>
      </div>
    </div>
  );
}
