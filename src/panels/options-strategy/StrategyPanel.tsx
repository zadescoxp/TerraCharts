"use client";

import { useEffect, useMemo, useState } from "react";
import { FolderOpen, Plus, Save, Trash2, X } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import { gate } from "@/core/entitlements";
import type { OptionQuote } from "@/core/types";
import { chainRows } from "@/options/aggregate";
import { expiriesOf, forwardOf } from "@/options/analytics";
import { useChain, useQuotes } from "@/options/client/data";
import { onLeg, type StrategyLeg } from "@/options/client/legs";
import { b76Delta, yearsTo } from "@/options/math";
import { netPremium, payoffCurve, strategyGreeks } from "@/options/strategy";
import { C, fmtDte, fmtExpiry, fmtGreek, fmtIv, fmtPrice, fmtStrike, fmtUsd, VENUE_LABEL } from "@/options/format";
import { Plot } from "@/options/ui/Plot";
import { OptionsToolbar, PanelState, Stat, StatRow, pickExpiry, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface StrategyParams extends OptionsParams {
  legs?: StrategyLeg[];
  daysForward?: number;
  /** IV shift in vol points (decimal, 0.05 = +5). */
  ivShift?: number;
  name?: string;
  pickExpiry?: number | null;
}

interface Saved {
  name: string;
  base: string;
  legs: StrategyLeg[];
  savedAt: number;
}
const STORE = "terracharts:option-strategies";
const loadSaved = (): Saved[] => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "[]");
  } catch {
    return [];
  }
};

type Preset = "straddle" | "strangle" | "bull call" | "bear put" | "iron condor" | "risk reversal" | "butterfly";
const PRESETS: Preset[] = ["straddle", "strangle", "bull call", "bear put", "iron condor", "risk reversal", "butterfly"];

export default function StrategyPanel(props: PanelProps<StrategyParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, spot, data, loading, error } = useQuotes(panel.base, panel.venues);
  const allChain = useChain(panel.base);
  const legs = useMemo(() => params.legs ?? [], [params.legs]);
  const daysForward = params.daysForward ?? 0;
  const ivShift = params.ivShift ?? 0;
  const [now, setNow] = useState(() => Date.now());
  const [savedOpen, setSavedOpen] = useState(false);
  const [saved, setSaved] = useState<Saved[]>([]);

  useEffect(() => setTitle(params.name ? `Strategy · ${params.name}` : `${panel.base} Strategy`), [panel.base, params.name, setTitle]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Legs sent from the option chain on the same link channel.
  useEffect(
    () => onLeg(panel.channel, (leg) => updateParams({ legs: [...(props.params.legs ?? []), leg] })),
    [panel.channel, updateParams, props.params.legs],
  );

  const live = useMemo(() => new Map((allChain.data?.quotes ?? []).map((q) => [q.instrumentId, q])), [allChain.data]);
  const active = useMemo(() => legs.filter((l) => l.base === panel.base && l.expiry > now), [legs, panel.base, now]);
  const hidden = legs.length - active.length;
  const legsForMath = useMemo(
    () => active.map((l) => ({ ...l, iv: live.get(l.instrumentId)?.markIv || l.iv })),
    [active, live],
  );
  const S = Number.isFinite(spot) ? spot : forwardOf(quotes);
  const curve = useMemo(() => payoffCurve(legsForMath, S, now, daysForward, ivShift), [legsForMath, S, now, daysForward, ivShift]);
  const greeks = useMemo(() => strategyGreeks(legsForMath, S, now, ivShift), [legsForMath, S, now, ivShift]);
  const markPnl = legsForMath.reduce((s, l) => {
    const q = live.get(l.instrumentId);
    return s + (q ? l.qty * (q.mark - l.entry) : 0);
  }, 0);
  const premium = netPremium(legsForMath);

  // Leg picker.
  const expiries = useMemo(() => expiriesOf(quotes).filter((e) => e - now > 3600_000), [quotes, now]);
  const pickExp = pickExpiry(expiries, params.pickExpiry, 1);
  const rows = useMemo(() => (pickExp ? chainRows(quotes, pickExp) : []), [quotes, pickExp]);
  const F = useMemo(() => forwardOf(quotes.filter((q) => q.expiry === pickExp)), [quotes, pickExp]);
  const [pickStrike, setPickStrike] = useState<number | null>(null);
  const strike = pickStrike && rows.some((r) => r.strike === pickStrike) ? pickStrike : rows.reduce<number | null>((b, r) => (b === null || Math.abs(r.strike - F) < Math.abs(b - F) ? r.strike : b), null);

  const legFrom = (q: OptionQuote, qty: number): StrategyLeg => ({
    instrumentId: q.instrumentId,
    venue: q.venue,
    base: q.base,
    expiry: q.expiry,
    strike: q.strike,
    optionType: q.optionType,
    qty,
    entry: qty > 0 ? q.ask ?? q.mark : q.bid ?? q.mark,
    iv: q.markIv,
  });
  /** Best quote (most OI) for a strike/type at the picked expiry. */
  const quoteAt = (k: number, type: "call" | "put") => {
    const r = rows.find((x) => x.strike === k)?.[type];
    return r ? r.quotes.reduce((a, b) => (b.openInterest > a.openInterest ? b : a)) : undefined;
  };
  const strikeAtDelta = (type: "call" | "put", target: number) => {
    const T = pickExp ? yearsTo(pickExp, now) : 0;
    let best: number | null = null, bd = Infinity;
    for (const r of rows) {
      const q = r[type];
      if (!q || !(q.markIv > 0)) continue;
      const d = Math.abs(b76Delta(type, F, r.strike, T, q.markIv)) - target;
      if (Math.abs(d) < bd) [bd, best] = [Math.abs(d), r.strike];
    }
    return best;
  };
  const addLegs = (list: (StrategyLeg | undefined)[]) => {
    const ok = list.filter((l): l is StrategyLeg => !!l);
    if (ok.length) updateParams({ legs: [...legs, ...ok] });
  };
  const add = (type: "call" | "put", qty: number) => {
    const q = strike !== null ? quoteAt(strike, type) : undefined;
    if (q) addLegs([legFrom(q, qty)]);
  };
  const applyPreset = (p: Preset) => {
    const atm = strike ?? NaN;
    const c25 = strikeAtDelta("call", 0.25), p25 = strikeAtDelta("put", 0.25);
    const c10 = strikeAtDelta("call", 0.1), p10 = strikeAtDelta("put", 0.1);
    const ks = rows.map((r) => r.strike);
    const step = (k: number, n: number) => ks[Math.min(Math.max(ks.indexOf(k) + n, 0), ks.length - 1)];
    const L = (k: number | null | undefined, t: "call" | "put", qty: number) => (k != null ? (() => { const q = quoteAt(k, t); return q ? legFrom(q, qty) : undefined; })() : undefined);
    const map: Record<Preset, (StrategyLeg | undefined)[]> = {
      straddle: [L(atm, "call", 1), L(atm, "put", 1)],
      strangle: [L(c25, "call", 1), L(p25, "put", 1)],
      "bull call": [L(atm, "call", 1), L(c25, "call", -1)],
      "bear put": [L(atm, "put", 1), L(p25, "put", -1)],
      "iron condor": [L(p10, "put", 1), L(p25, "put", -1), L(c25, "call", -1), L(c10, "call", 1)],
      "risk reversal": [L(c25, "call", 1), L(p25, "put", -1)],
      butterfly: [L(step(atm, -2), "call", 1), L(atm, "call", -2), L(step(atm, 2), "call", 1)],
    };
    addLegs(map[p]);
  };

  const save = () => {
    if (!gate("options-strategy")) return;
    const name = window.prompt("Save strategy as", params.name ?? `${panel.base} strategy`);
    if (!name) return;
    const list = loadSaved().filter((s) => s.name !== name);
    list.unshift({ name, base: panel.base, legs, savedAt: Date.now() });
    localStorage.setItem(STORE, JSON.stringify(list.slice(0, 50)));
    updateParams({ name });
  };
  const setLeg = (i: number, patch: Partial<StrategyLeg>) => updateParams({ legs: legs.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  return (
    <div className="flex h-full flex-col text-[12px]">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <div className="relative">
              <button
                onClick={() => {
                  if (!gate("options-strategy")) return;
                  setSaved(loadSaved());
                  setSavedOpen((o) => !o);
                }}
                className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-white/5 hover:text-text"
              >
                <FolderOpen size={12} /> Open
              </button>
              {savedOpen && (
                <div className="absolute right-0 top-7 z-20 w-60 rounded-lg border border-line-strong bg-overlay p-1 shadow-2xl">
                  {!saved.length && <div className="px-2 py-1.5 text-[11px] text-faint">No saved strategies yet</div>}
                  {saved.map((s) => (
                    <div key={s.name} className="group flex items-center rounded-md hover:bg-white/5">
                      <button
                        className="flex-1 px-2 py-1.5 text-left text-[12px]"
                        onClick={() => {
                          updateParams({ legs: s.legs, name: s.name });
                          panel.setBase(s.base);
                          setSavedOpen(false);
                        }}
                      >
                        {s.name} <span className="text-faint">· {s.base} · {s.legs.length} legs</span>
                      </button>
                      <button
                        className="px-2 text-faint opacity-0 hover:text-down group-hover:opacity-100"
                        onClick={() => {
                          const list = loadSaved().filter((x) => x.name !== s.name);
                          localStorage.setItem(STORE, JSON.stringify(list));
                          setSaved(list);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button onClick={save} disabled={!legs.length} className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-white/5 hover:text-text disabled:opacity-40">
              <Save size={12} /> Save
            </button>
            {legs.length > 0 && (
              <button onClick={() => updateParams({ legs: [], name: undefined })} className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-white/5 hover:text-down">
                <Trash2 size={12} /> Clear
              </button>
            )}
          </>
        }
      />
      {/* Leg picker */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
        <select value={pickExp ?? ""} onChange={(e) => updateParams({ pickExpiry: Number(e.target.value) })} className="h-6 rounded-md bg-raised px-1 text-[11px] outline-none">
          {expiries.map((e) => (
            <option key={e} value={e}>{fmtExpiry(e)} · {fmtDte(e, now)}</option>
          ))}
        </select>
        <select value={strike ?? ""} onChange={(e) => setPickStrike(Number(e.target.value))} className="num h-6 rounded-md bg-raised px-1 text-[11px] outline-none">
          {rows.map((r) => (
            <option key={r.strike} value={r.strike}>{fmtStrike(r.strike)}{Math.abs(r.strike - F) === Math.min(...rows.map((x) => Math.abs(x.strike - F))) ? " · ATM" : ""}</option>
          ))}
        </select>
        {(["call", "put"] as const).map((t) => (
          <div key={t} className="flex items-center gap-0.5">
            <button onClick={() => add(t, 1)} className="flex h-6 items-center gap-0.5 rounded-md bg-up-soft px-1.5 text-[11px] text-up hover:brightness-125"><Plus size={10} />Buy {t === "call" ? "C" : "P"}</button>
            <button onClick={() => add(t, -1)} className="flex h-6 items-center gap-0.5 rounded-md bg-down-soft px-1.5 text-[11px] text-down hover:brightness-125"><Plus size={10} />Sell {t === "call" ? "C" : "P"}</button>
          </div>
        ))}
        <span className="mx-1 h-4 w-px bg-line" />
        <select
          value=""
          onChange={(e) => e.target.value && applyPreset(e.target.value as Preset)}
          className="h-6 rounded-md bg-raised px-1 text-[11px] capitalize text-muted outline-none"
        >
          <option value="">Presets…</option>
          {PRESETS.map((p) => (
            <option key={p} value={p} className="capitalize">{p}</option>
          ))}
        </select>
      </div>
      <PanelState loading={loading && !data} error={error} empty={false}>
        {!active.length ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 p-6 text-center text-xs text-faint">
            <span className="text-muted">Build a strategy</span>
            <span>Add legs above, pick a preset, or use Buy / Sell on a contract in the Option Chain (same link colour).</span>
            {hidden > 0 && <span>{hidden} leg(s) are for another underlying or have expired.</span>}
          </div>
        ) : (
          <>
            <StatRow>
              <Stat label={premium >= 0 ? "Net debit" : "Net credit"} value={fmtUsd(Math.abs(premium))} tone={premium >= 0 ? "down" : "up"} />
              <Stat label="Mark P&L" value={fmtUsd(markPnl)} tone={markPnl >= 0 ? "up" : "down"} />
              <Stat label="Max profit" value={curve?.unboundedProfit ? "Unlimited" : fmtUsd(curve?.maxProfit)} tone="up" />
              <Stat label="Max loss" value={curve?.unboundedLoss ? "Unlimited" : fmtUsd(curve?.maxLoss)} tone="down" />
              <Stat label="Breakeven" value={curve?.breakevens.length ? curve.breakevens.map((b) => fmtStrike(Math.round(b))).join(" / ") : "–"} />
              <Stat label="Δ" value={fmtGreek(greeks.delta, "delta")} />
              <Stat label="Γ" value={fmtGreek(greeks.gamma, "gamma")} />
              <Stat label="Θ/day" value={fmtUsd(greeks.theta)} tone={greeks.theta >= 0 ? "up" : "down"} />
              <Stat label="Vega" value={fmtUsd(greeks.vega)} />
            </StatRow>
            <div className="min-h-0 flex-1 p-1">
              {curve && (
                <Plot
                  static
                  series={[
                    { id: "exp", label: `At expiry ${fmtExpiry(curve.firstExpiry)}`, color: C.terra, data: curve.xs.map((x, i) => ({ x, y: curve.expiry[i] })), width: 2 },
                    { id: "today", label: daysForward ? `T+${daysForward}d` : "Today", color: C.teal, data: curve.xs.map((x, i) => ({ x, y: curve.today[i] })), dash: [4, 3] },
                  ]}
                  hLines={[{ value: 0, color: C.lineStrong }]}
                  vLines={[
                    { value: S, color: C.text, label: `Spot ${fmtPrice(S)}` },
                    ...curve.breakevens.map((b) => ({ value: b, color: C.amber, dash: [2, 3] })),
                  ]}
                  yFormat={(v) => fmtUsd(v, 1)}
                  xFormat={fmtStrike}
                  tooltipExtra={(x) => `${((x / S - 1) * 100).toFixed(1)}% from spot`}
                />
              )}
            </div>
            <div className="flex h-8 shrink-0 items-center gap-3 border-t border-line px-2 text-[11px] text-muted">
              <label className="flex items-center gap-1.5">
                Time
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.floor(((curve?.firstExpiry ?? now) - now) / 864e5))}
                  value={daysForward}
                  onChange={(e) => updateParams({ daysForward: Number(e.target.value) })}
                  className="w-28 accent-[var(--color-teal)]"
                />
                <span className="num w-10 text-text">T+{daysForward}d</span>
              </label>
              <label className="flex items-center gap-1.5">
                IV shift
                <input type="range" min={-30} max={30} value={Math.round(ivShift * 100)} onChange={(e) => updateParams({ ivShift: Number(e.target.value) / 100 })} className="w-28 accent-[var(--color-teal)]" />
                <span className="num w-10 text-text">{ivShift >= 0 ? "+" : ""}{Math.round(ivShift * 100)}</span>
              </label>
            </div>
            <div className="max-h-[38%] shrink-0 overflow-auto border-t border-line">
              <table className="w-full border-collapse">
                <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wide text-faint">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1 text-left font-medium">Qty</th>
                    <th className="px-2 py-1 text-left font-medium">Contract</th>
                    <th className="px-2 py-1 text-right font-medium">Entry</th>
                    <th className="px-2 py-1 text-right font-medium">Mark</th>
                    <th className="px-2 py-1 text-right font-medium">P&L</th>
                    <th className="px-2 py-1 text-right font-medium">IV</th>
                    <th className="px-2 py-1 text-right font-medium">Δ</th>
                    <th className="w-6" />
                  </tr>
                </thead>
                <tbody>
                  {legs.map((l, i) => {
                    const q = live.get(l.instrumentId);
                    const off = l.base !== panel.base || l.expiry <= now;
                    const pnl = q ? l.qty * (q.mark - l.entry) : NaN;
                    return (
                      <tr key={`${l.instrumentId}-${i}`} className={`h-[24px] border-b border-line/60 ${off ? "opacity-40" : ""}`}>
                        <td className="px-2">
                          <input
                            type="number"
                            step="0.1"
                            value={l.qty}
                            onChange={(e) => setLeg(i, { qty: Number(e.target.value) || 0 })}
                            className={`num w-14 rounded bg-raised px-1 text-[12px] outline-none ${l.qty >= 0 ? "text-up" : "text-down"}`}
                          />
                        </td>
                        <td className="whitespace-nowrap px-2">
                          {l.base} {fmtExpiry(l.expiry)} <span className="num font-medium">{fmtStrike(l.strike)}</span>{" "}
                          <span className={l.optionType === "call" ? "text-up" : "text-down"}>{l.optionType === "call" ? "C" : "P"}</span>
                          <span className="ml-1 text-faint">{VENUE_LABEL[l.venue] ?? l.venue}</span>
                        </td>
                        <td className="px-2 text-right">
                          <input
                            type="number"
                            value={Number(l.entry.toPrecision(6))}
                            onChange={(e) => setLeg(i, { entry: Number(e.target.value) || 0 })}
                            className="num w-20 rounded bg-raised px-1 text-right text-[12px] outline-none"
                          />
                        </td>
                        <td className="num px-2 text-right text-muted">{fmtPrice(q?.mark)}</td>
                        <td className={`num px-2 text-right ${pnl >= 0 ? "text-up" : "text-down"}`}>{fmtUsd(pnl)}</td>
                        <td className="num px-2 text-right text-muted">{fmtIv(q?.markIv ?? l.iv)}</td>
                        <td className="num px-2 text-right text-muted">{fmtGreek(q ? q.greeks.delta * l.qty : NaN, "delta")}</td>
                        <td className="px-1">
                          <button onClick={() => updateParams({ legs: legs.filter((_, j) => j !== i) })} className="text-faint hover:text-down">
                            <X size={12} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </PanelState>
    </div>
  );
}
