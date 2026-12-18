"use client";

import { useEffect, useMemo } from "react";
import type { PanelProps } from "@/core/panels";
import { exposureByStrike, expiriesOf, gammaProfile } from "@/options/analytics";
import { useQuotes } from "@/options/client/data";
import { useMetricHistory } from "@/options/client/history";
import { C, fmtDate, fmtPrice, fmtStrike, fmtUsd } from "@/options/format";
import { Plot } from "@/options/ui/Plot";
import { ExpiryTabs, LiveBadge, MiniSeg, OptionsToolbar, PanelState, Stat, StatRow, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface GexParams extends OptionsParams {
  expiry?: number | null;
  mode?: "net" | "split" | "dex";
  lower?: "profile" | "history";
}

export default function GexPanel(props: PanelProps<GexParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh, spot } = useQuotes(panel.base, panel.venues);
  const expiries = useMemo(() => expiriesOf(quotes), [quotes]);
  const expiry = params.expiry && expiries.includes(params.expiry) ? params.expiry : null;
  const mode = params.mode ?? "net";
  const lower = params.lower ?? "profile";

  useEffect(() => setTitle(`${panel.base} Dealer Gamma`), [panel.base, setTitle]);

  const qs = useMemo(() => (expiry ? quotes.filter((q) => q.expiry === expiry) : quotes), [quotes, expiry]);
  const S = Number.isFinite(spot) ? spot : NaN;
  const rows = useMemo(() => (Number.isFinite(S) ? exposureByStrike(qs, S) : []), [qs, S]);
  const profile = useMemo(() => (Number.isFinite(S) ? gammaProfile(qs, S, 0.25, 81) : { points: [], flip: NaN }), [qs, S]);
  const total = rows.reduce((s, r) => s + r.netGex, 0);
  const dex = rows.reduce((s, r) => s + r.dex, 0);
  const callWall = rows.reduce<(typeof rows)[number] | null>((b, r) => (!b || r.callGex > b.callGex ? r : b), null);
  const putWall = rows.reduce<(typeof rows)[number] | null>((b, r) => (!b || r.putGex < b.putGex ? r : b), null);
  const hist = useMetricHistory(panel.base, "gex", "1h", 24 * 14, !expiry && !panel.venues ? total : undefined);

  const xDomain: [number, number] | undefined = Number.isFinite(S) ? [S * 0.7, S * 1.3] : undefined;
  const vLines = [
    { value: S, color: C.text, label: `Spot ${fmtPrice(S)}` },
    { value: profile.flip, color: C.amber, label: `Zero Γ ${fmtStrike(Math.round(profile.flip || 0))}`, dash: [5, 3] },
  ];

  return (
    <div className="flex h-full flex-col">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={mode} options={["net", "split", "dex"] as const} onChange={(m) => updateParams({ mode: m })} labels={{ net: "Net GEX", split: "Calls / puts", dex: "DEX" }} />
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <ExpiryTabs expiries={expiries} value={expiry} onChange={(e) => updateParams({ expiry: e })} allowAll />
      <StatRow>
        <Stat label="Net GEX / 1%" value={fmtUsd(total)} tone={total >= 0 ? "up" : "down"} title="Dealer gamma in $ per 1% move. Positive: dealers dampen moves; negative: they amplify them" />
        <Stat label="Zero gamma" value={Number.isFinite(profile.flip) ? fmtStrike(Math.round(profile.flip)) : "none ±25%"} tone="terra" title="Spot level where total dealer gamma changes sign" />
        <Stat label="Call wall" value={callWall ? fmtStrike(callWall.strike) : "–"} tone="up" title="Strike with the largest positive call gamma" />
        <Stat label="Put wall" value={putWall ? fmtStrike(putWall.strike) : "–"} tone="down" title="Strike with the largest negative put gamma" />
        <Stat label="Net DEX" value={fmtUsd(dex)} title="Σ Δ · OI · spot, calls +, puts −" />
        <Stat label="Regime" value={Number.isFinite(profile.flip) ? (S > profile.flip ? "Long γ (above flip)" : "Short γ (below flip)") : total >= 0 ? "Long γ" : "Short γ"} tone="muted" />
      </StatRow>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-[3] p-1">
          <PanelState loading={loading && !data} error={error} empty={!rows.length}>
            <Plot
              yZero
              xDomain={xDomain}
              resetKey={`${panel.base}-${expiry}-${mode}`}
              series={
                mode === "net"
                  ? [{ id: "net", label: "Net GEX by strike", type: "bar", color: C.up, colorOf: (p) => (p.y >= 0 ? C.up : C.down), data: rows.map((r) => ({ x: r.strike, y: r.netGex })) }]
                  : mode === "split"
                    ? [
                        { id: "c", label: "Call GEX", type: "bar", color: C.up, data: rows.map((r) => ({ x: r.strike, y: r.callGex })) },
                        { id: "p", label: "Put GEX", type: "bar", color: C.down, data: rows.map((r) => ({ x: r.strike, y: r.putGex })) },
                      ]
                    : [{ id: "dex", label: "Delta exposure by strike", type: "bar", color: C.violet, colorOf: (p) => (p.y >= 0 ? C.teal : C.violet), data: rows.map((r) => ({ x: r.strike, y: r.dex })) }]
              }
              vLines={vLines}
              yFormat={(v) => fmtUsd(v, 0)}
              xFormat={fmtStrike}
            />
          </PanelState>
        </div>
        <div className="flex h-7 shrink-0 items-center gap-2 border-t border-line px-2 text-[11px] text-muted">
          <span>{lower === "profile" ? "Total GEX vs hypothetical spot" : "Total GEX history (all venues, all expiries)"}</span>
          <div className="ml-auto">
            <MiniSeg value={lower} options={["profile", "history"] as const} onChange={(l) => updateParams({ lower: l })} labels={{ profile: "Profile", history: "History" }} />
          </div>
        </div>
        <div className="min-h-0 flex-[2] p-1">
          {lower === "profile" ? (
            <PanelState loading={loading && !data} error={error} empty={!profile.points.length}>
              <Plot
                static
                legend={false}
                series={[{ id: "prof", label: "Total GEX", color: C.terra, type: "area", data: profile.points.map((p) => ({ x: p.spot, y: p.gex })) }]}
                vLines={vLines}
                hLines={[{ value: 0, color: C.lineStrong }]}
                yFormat={(v) => fmtUsd(v, 0)}
                xFormat={fmtStrike}
              />
            </PanelState>
          ) : (
            <PanelState loading={hist.loading && !hist.data.length} error={hist.error} empty={!hist.data.length} emptyText="GEX history accrues from server snapshots every 5 minutes">
              <Plot
                xType="time"
                legend={false}
                series={[{ id: "h", label: "Total GEX", color: C.terra, type: "area", data: hist.data.map((p) => ({ x: p.time, y: p.value })) }]}
                hLines={[{ value: 0, color: C.lineStrong }]}
                yFormat={(v) => fmtUsd(v, 0)}
                xFormat={(v) => fmtDate(v, true)}
              />
            </PanelState>
          )}
        </div>
      </div>
    </div>
  );
}
