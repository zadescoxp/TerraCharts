"use client";

import { useEffect, useMemo } from "react";
import type { PanelProps } from "@/core/panels";
import { termStructure } from "@/options/analytics";
import { useNow, useQuotes } from "@/options/client/data";
import { useChainMetrics, useDvol, useMetricHistory, useRealisedVol } from "@/options/client/history";
import { C, fmtDate, fmtExpiry, fmtIv, VENUE_COLOR, VENUE_LABEL } from "@/options/format";
import { Plot, type PlotSeries } from "@/options/ui/Plot";
import { LiveBadge, MiniSeg, OptionsToolbar, PanelState, Stat, StatRow, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface TermParams extends OptionsParams {
  range?: "7D" | "30D" | "90D" | "1Y";
  byVenue?: boolean;
}

const RANGE = { "7D": { res: "1h", limit: 7 * 24 }, "30D": { res: "1h", limit: 30 * 24 }, "90D": { res: "1d", limit: 90 }, "1Y": { res: "1d", limit: 365 } } as const;

export default function TermStructurePanel(props: PanelProps<TermParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh } = useQuotes(panel.base, panel.venues);
  const range = params.range ?? "30D";
  const byVenue = params.byVenue ?? true;
  const r = RANGE[range];
  const hasDvol = panel.base === "BTC" || panel.base === "ETH";
  const dvol = useDvol(panel.base, r.res, r.limit);
  const metrics = useChainMetrics(quotes);
  const atmHist = useMetricHistory(panel.base, "atm30", r.res, r.limit, metrics?.atm30);
  const rv = useRealisedVol(panel.base, 30, range === "1Y" ? 365 : 120);

  useEffect(() => setTitle(`${panel.base} Term Structure`), [panel.base, setTitle]);

  const term = useMemo<PlotSeries[]>(() => {
    if (!byVenue) {
      const t = termStructure(quotes);
      return [{ id: "agg", label: "ATM IV (all venues)", color: C.terra, data: t.map((p) => ({ x: p.days, y: p.atm })) }];
    }
    const venues = [...new Set(quotes.map((q) => q.venue))];
    return venues.map((v) => ({
      id: v,
      label: VENUE_LABEL[v],
      color: VENUE_COLOR[v],
      data: termStructure(quotes.filter((q) => q.venue === v)).map((p) => ({ x: p.days, y: p.atm })),
    }));
  }, [quotes, byVenue]);

  const expiryOfDays = useMemo(() => {
    const t = termStructure(quotes);
    return (d: number) => {
      const p = t.reduce<(typeof t)[number] | null>((b, x) => (!b || Math.abs(x.days - d) < Math.abs(b.days - d) ? x : b), null);
      return p && Math.abs(p.days - d) < 1 ? fmtExpiry(p.expiry) : `${d.toFixed(0)}d`;
    };
  }, [quotes]);

  const rvNow = rv.data[rv.data.length - 1]?.value;
  const now = useNow(60_000);
  const rvFrom = now - r.limit * (r.res === "1h" ? 3600_000 : 864e5);

  const hist: PlotSeries[] = [];
  if (hasDvol && dvol.data.length)
    hist.push({ id: "dvol", label: "DVOL", color: C.terra, type: "area", data: dvol.data.map((c) => ({ x: c.time, y: c.close / 100 })) });
  else if (atmHist.data.length)
    hist.push({ id: "atm30", label: "30d ATM IV (snapshots)", color: C.terra, type: "area", data: atmHist.data.map((p) => ({ x: p.time, y: p.value })) });
  if (rv.data.length)
    hist.push({ id: "rv", label: "Realised vol 30d", color: C.teal, data: rv.data.filter((p) => p.time >= rvFrom - 864e5).map((p) => ({ x: p.time, y: p.value })) });
  const histLoading = (hasDvol ? dvol.loading : atmHist.loading) && !hist.length;
  const ivNow = hasDvol ? (dvol.data[dvol.data.length - 1]?.close ?? NaN) / 100 : metrics?.atm30;

  return (
    <div className="flex h-full flex-col">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={byVenue ? "venue" : "agg"} options={["venue", "agg"] as const} onChange={(v) => updateParams({ byVenue: v === "venue" })} labels={{ venue: "By venue", agg: "Aggregate" }} />
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <StatRow>
        <Stat label="ATM 7d" value={fmtIv(metrics?.atm7)} />
        <Stat label="ATM 30d" value={fmtIv(metrics?.atm30)} tone="terra" />
        <Stat label="ATM 90d" value={fmtIv(metrics?.atm90)} />
        {hasDvol && <Stat label="DVOL" value={fmtIv(ivNow)} />}
        <Stat label="RV 30d" value={fmtIv(rvNow)} />
        <Stat label="IV − RV" value={Number.isFinite((metrics?.atm30 ?? NaN) - (rvNow ?? NaN)) ? `${(((metrics?.atm30 ?? 0) - (rvNow ?? 0)) * 100).toFixed(1)} pts` : "–"} tone={(metrics?.atm30 ?? 0) > (rvNow ?? 0) ? "up" : "down"} title="Volatility risk premium: 30d implied minus 30d realised" />
        <Stat label="Slope 7→90" value={Number.isFinite((metrics?.atm90 ?? NaN) - (metrics?.atm7 ?? NaN)) ? `${(((metrics?.atm90 ?? 0) - (metrics?.atm7 ?? 0)) * 100).toFixed(1)} pts` : "–"} title="Positive = contango, negative = backwardation" />
      </StatRow>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 p-1">
          <PanelState loading={loading && !data} error={error} empty={!term.some((s) => s.data.length)}>
            <Plot
              series={term.map((s) => ({ ...s, width: 1.8 }))}
              hLines={rvNow ? [{ value: rvNow, color: C.teal, label: `RV30 ${fmtIv(rvNow)}` }] : []}
              yFormat={(v) => fmtIv(v, 0)}
              xFormat={expiryOfDays}
              static
            />
          </PanelState>
        </div>
        <div className="flex h-7 shrink-0 items-center gap-2 border-t border-line px-2 text-[11px] text-muted">
          <span>{hasDvol ? "DVOL (Deribit 30d implied vol index)" : "30d ATM IV history"} vs realised</span>
          <div className="ml-auto">
            <MiniSeg value={range} options={["7D", "30D", "90D", "1Y"] as const} onChange={(v) => updateParams({ range: v })} />
          </div>
        </div>
        <div className="min-h-0 flex-1 p-1">
          <PanelState
            loading={histLoading}
            error={dvol.error ?? atmHist.error}
            empty={!hist.length}
            emptyText="History accrues from server snapshots every 5 minutes"
          >
            <Plot
              xType="time"
              series={hist}
              resetKey={`${panel.base}-${range}`}
              yFormat={(v) => fmtIv(v, 0)}
              xFormat={(v) => fmtDate(v, r.res === "1h")}
              xDomain={[rvFrom, now]}
            />
          </PanelState>
        </div>
      </div>
    </div>
  );
}
