"use client";

import { useEffect, useMemo } from "react";
import type { PanelProps } from "@/core/panels";
import { expiriesOf, maxPain, oiByStrike, putCallRatios } from "@/options/analytics";
import { useNow, useQuotes } from "@/options/client/data";
import { C, fmtCompact, fmtPrice, fmtStrike, fmtUsd } from "@/options/format";
import { Plot } from "@/options/ui/Plot";
import { ExpiryTabs, LiveBadge, MiniSeg, OptionsToolbar, PanelState, Stat, StatRow, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface OiParams extends OptionsParams {
  /** null = all expiries. */
  expiry?: number | null;
  metric?: "oi" | "volume";
  unit?: "coin" | "usd";
}

export default function OpenInterestPanel(props: PanelProps<OiParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh, spot } = useQuotes(panel.base, panel.venues);
  const expiries = useMemo(() => expiriesOf(quotes), [quotes]);
  const expiry = params.expiry && expiries.includes(params.expiry) ? params.expiry : null;
  const metric = params.metric ?? "oi";
  const unit = params.unit ?? "coin";

  useEffect(() => setTitle(`${panel.base} OI by Strike`), [panel.base, setTitle]);

  const qs = useMemo(() => (expiry ? quotes.filter((q) => q.expiry === expiry) : quotes), [quotes, expiry]);
  const rows = useMemo(() => oiByStrike(qs), [qs]);
  const now = useNow(60_000);
  const mp = useMemo(() => maxPain(expiry ? qs : quotes.filter((q) => q.expiry === expiries.find((e) => e - now > 3600_000))), [qs, quotes, expiry, expiries, now]);
  const pcr = useMemo(() => putCallRatios(qs), [qs]);
  const k = unit === "usd" && Number.isFinite(spot) ? spot : 1;
  const fmt = unit === "usd" ? (v: number) => fmtUsd(v) : (v: number) => fmtCompact(v);
  const call = (r: (typeof rows)[number]) => (metric === "oi" ? r.callOi : r.callVol) * k;
  const put = (r: (typeof rows)[number]) => (metric === "oi" ? r.putOi : r.putVol) * k;

  // Default to strikes holding 98% of OI, so far wings don't flatten the view.
  const xDomain = useMemo<[number, number] | undefined>(() => {
    if (!rows.length) return undefined;
    const tot = rows.reduce((s, r) => s + call(r) + put(r), 0);
    let acc = 0, lo = rows[0].strike, hi = rows[rows.length - 1].strike;
    for (const r of rows) {
      acc += call(r) + put(r);
      if (acc >= tot * 0.01) { lo = r.strike; break; }
    }
    acc = 0;
    for (const r of [...rows].reverse()) {
      acc += call(r) + put(r);
      if (acc >= tot * 0.01) { hi = r.strike; break; }
    }
    if (Number.isFinite(spot)) [lo, hi] = [Math.min(lo, spot * 0.9), Math.max(hi, spot * 1.1)];
    return [lo, hi];
  }, [rows, metric, unit]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full flex-col">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={metric} options={["oi", "volume"] as const} onChange={(m) => updateParams({ metric: m })} labels={{ oi: "Open interest", volume: "24h volume" }} />
            <MiniSeg value={unit} options={["coin", "usd"] as const} onChange={(u) => updateParams({ unit: u })} labels={{ coin: panel.base, usd: "USD" }} />
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <ExpiryTabs expiries={expiries} value={expiry} onChange={(e) => updateParams({ expiry: e })} allowAll />
      <StatRow>
        <Stat label="Call OI" value={fmt(pcr.callOi * k)} tone="up" />
        <Stat label="Put OI" value={fmt(pcr.putOi * k)} tone="down" />
        <Stat label="P/C OI" value={Number.isFinite(pcr.oi) ? pcr.oi.toFixed(2) : "–"} />
        <Stat label="P/C vol" value={Number.isFinite(pcr.volume) ? pcr.volume.toFixed(2) : "–"} />
        <Stat label="Notional" value={fmtUsd((pcr.callOi + pcr.putOi) * (Number.isFinite(spot) ? spot : 0))} />
        <Stat label={expiry ? "Max pain" : "Max pain (next)"} value={fmtStrike(mp || 0)} tone="terra" />
        <Stat label="Index" value={fmtPrice(spot)} tone="muted" />
      </StatRow>
      <div className="min-h-0 flex-1 p-1">
        <PanelState loading={loading && !data} error={error} empty={!rows.length}>
          <Plot
            yZero
            xDomain={xDomain}
            resetKey={`${panel.base}-${expiry}`}
            series={[
              { id: "calls", label: metric === "oi" ? "Call OI" : "Call volume", type: "bar", color: C.up, data: rows.map((r) => ({ x: r.strike, y: call(r) })) },
              { id: "puts", label: metric === "oi" ? "Put OI" : "Put volume", type: "bar", color: C.down, data: rows.map((r) => ({ x: r.strike, y: put(r) })) },
            ]}
            vLines={[
              { value: spot, color: C.text, label: `Spot ${fmtPrice(spot)}` },
              { value: mp, color: C.terra, label: `Max pain ${fmtStrike(mp || 0)}`, dash: [5, 3] },
            ]}
            yFormat={fmt}
            xFormat={fmtStrike}
          />
        </PanelState>
      </div>
    </div>
  );
}
