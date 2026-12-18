"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import type { Candle } from "@/core/types";
import { chainRows, type AggQuote, type ChainRow } from "@/options/aggregate";
import { expiriesOf, forwardOf, maxPain, putCallRatios } from "@/options/analytics";
import { fetchHistory, useQuotes } from "@/options/client/data";
import { sendLeg } from "@/options/client/legs";
import { fmtCompact, fmtDte, fmtExpiry, fmtGreek, fmtIv, fmtPrice, fmtStrike, VENUE_COLOR, VENUE_LABEL, C } from "@/options/format";
import { Plot } from "@/options/ui/Plot";
import {
  ExpiryTabs, LiveBadge, MiniSeg, OptionsToolbar, PanelState, Stat, StatRow,
  pickExpiry, useOptionsPanel, type OptionsParams,
} from "@/options/ui/chrome";

export interface ChainParams extends OptionsParams {
  expiry?: number | null;
  /** Strikes shown around ATM: number of strikes each side, or 0 = all. */
  range?: number;
  view?: "greeks" | "prices";
}

type Col = { id: string; label: string; title: string; get: (q: AggQuote) => React.ReactNode; cls?: string };

const COLS_GREEKS: Col[] = [
  { id: "oi", label: "OI", title: "Open interest (coin)", get: (q) => fmtCompact(q.openInterest), cls: "text-muted" },
  { id: "delta", label: "Δ", title: "Delta", get: (q) => fmtGreek(q.delta, "delta") },
  { id: "gamma", label: "Γ", title: "Gamma per $1", get: (q) => fmtGreek(q.gamma, "gamma"), cls: "text-muted" },
  { id: "theta", label: "Θ", title: "Theta, $/day", get: (q) => fmtGreek(q.theta, "theta"), cls: "text-muted" },
  { id: "vega", label: "Vega", title: "Vega, $ per vol pt", get: (q) => fmtGreek(q.vega, "vega"), cls: "text-muted" },
  { id: "iv", label: "IV", title: "Mark implied vol", get: (q) => fmtIv(q.markIv) },
];
const COLS_PRICES: Col[] = [
  { id: "oi", label: "OI", title: "Open interest (coin)", get: (q) => fmtCompact(q.openInterest), cls: "text-muted" },
  { id: "vol", label: "Vol", title: "24h volume (coin)", get: (q) => fmtCompact(q.volume24h), cls: "text-faint" },
  { id: "delta", label: "Δ", title: "Delta", get: (q) => fmtGreek(q.delta, "delta"), cls: "text-muted" },
  { id: "bidiv", label: "Bid IV", title: "Bid implied vol", get: (q) => fmtIv(q.bidIv), cls: "text-up/80" },
  { id: "iv", label: "Mark IV", title: "Mark implied vol", get: (q) => fmtIv(q.markIv) },
  { id: "askiv", label: "Ask IV", title: "Ask implied vol", get: (q) => fmtIv(q.askIv), cls: "text-down/80" },
];
const PRICE_COLS: Col[] = [
  { id: "bid", label: "Bid", title: "Best bid (USD)", get: (q) => fmtPrice(q.bid), cls: "text-up" },
  { id: "mark", label: "Mark", title: "Mark price (USD)", get: (q) => fmtPrice(q.mark), cls: "text-text" },
  { id: "ask", label: "Ask", title: "Best ask (USD)", get: (q) => fmtPrice(q.ask), cls: "text-down" },
];

// Remove lower priority columns symmetrically, preserving the strike in the middle.
// A selected contract still exposes the omitted fields in its details.
const PRIORITY = {
  greeks: ["mark", "delta", "iv", "gamma", "theta", "vega", "bid", "ask", "oi"],
  prices: ["mark", "iv", "bid", "ask", "bidiv", "askiv", "oi", "delta", "vol"],
};

export default function OptionChainPanel(props: PanelProps<ChainParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh, spot } = useQuotes(panel.base, panel.venues);
  const expiries = useMemo(() => expiriesOf(quotes), [quotes]);
  const expiry = pickExpiry(expiries, params.expiry, 1);
  const range = params.range ?? 15;
  const view = params.view ?? "greeks";
  const [sel, setSel] = useState<{ strike: number; type: "call" | "put" } | null>(null);

  useEffect(() => setTitle(`${panel.base} Options`), [panel.base, setTitle]);

  const expQuotes = useMemo(() => (expiry ? quotes.filter((q) => q.expiry === expiry) : []), [quotes, expiry]);
  const F = useMemo(() => forwardOf(expQuotes), [expQuotes]);
  const allRows = useMemo(() => (expiry ? chainRows(quotes, expiry) : []), [quotes, expiry]);
  const atmIdx = useMemo(() => {
    let best = 0;
    allRows.forEach((r, i) => {
      if (Math.abs(r.strike - F) < Math.abs(allRows[best].strike - F)) best = i;
    });
    return best;
  }, [allRows, F]);
  const rows = useMemo(() => (range > 0 ? allRows.slice(Math.max(0, atmIdx - range), atmIdx + range + 1) : allRows), [allRows, atmIdx, range]);
  const stats = useMemo(() => ({ pcr: putCallRatios(expQuotes), mp: maxPain(expQuotes) }), [expQuotes]);

  // Scroll ATM into view when the expiry or underlying changes.
  const scroller = useRef<HTMLDivElement>(null);
  const atmRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    const s = scroller.current;
    const a = atmRef.current;
    if (s && a) s.scrollTop = a.offsetTop - s.clientHeight / 2;
  }, [expiry, panel.base, rows.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const container = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(9);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      // Reserve space for the strike and scrollbar, then ~67px per numeric cell.
      setCapacity(Math.max(1, Math.min(9, Math.floor((entry.contentRect.width - 88) / 134))));
    });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, []);

  // Keep bid/ask and their IVs in pairs.
  const visible = PRIORITY[view].slice(0, capacity);
  if (visible.includes("bid") && !visible.includes("ask")) {
    if (view === "prices") visible.splice(1, 1, "ask");
    else visible.pop();
  }
  if (visible.includes("bidiv") && !visible.includes("askiv")) visible.pop();
  const columns = [...(view === "greeks" ? COLS_GREEKS : COLS_PRICES), ...PRICE_COLS];
  const left = columns.filter((c) => visible.includes(c.id));
  const right = [...left].reverse();
  const selected = sel ? rows.find((r) => r.strike === sel.strike)?.[sel.type] : undefined;
  const venueCount = new Set(expQuotes.map((q) => q.venue)).size;

  const cell = (r: ChainRow, side: "call" | "put", c: Col, i: number) => {
    const q = r[side];
    const itm = side === "call" ? r.strike < F : r.strike > F;
    const isSel = sel?.strike === r.strike && sel.type === side;
    return (
      <td
        key={`${side}-${c.id}-${i}`}
        onClick={() => q && setSel(isSel ? null : { strike: r.strike, type: side })}
        className={`num cursor-pointer px-1.5 text-right ${c.cls ?? ""} ${itm ? "bg-white/[0.025]" : ""} ${isSel ? "!bg-terra-soft" : ""}`}
      >
        {q ? c.get(q) : <span className="text-faint">·</span>}
      </td>
    );
  };

  return (
    <div ref={container} className="@container flex h-full flex-col text-[12px]">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={view} options={["greeks", "prices"] as const} onChange={(v) => updateParams({ view: v })} labels={{ greeks: "Greeks", prices: "IV / Bid-Ask" }} />
            <select
              value={range}
              onChange={(e) => updateParams({ range: Number(e.target.value) })}
              className="h-6 rounded-md bg-transparent px-1 text-[11px] text-muted outline-none hover:bg-white/5"
              title="Strikes around ATM"
            >
              {[8, 15, 25, 0].map((n) => (
                <option key={n} value={n} className="bg-raised">{n ? `±${n} strikes` : "All strikes"}</option>
              ))}
            </select>
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <ExpiryTabs expiries={expiries} value={expiry} onChange={(e) => updateParams({ expiry: e })} />
      <StatRow>
        <Stat label="Index" value={fmtPrice(spot)} />
        <Stat label="Forward" value={fmtPrice(F)} title="OI-weighted underlying/forward for this expiry" />
        <Stat label="Expiry" value={expiry ? `${fmtExpiry(expiry)} · ${fmtDte(expiry)}` : "–"} />
        <Stat label="Max pain" value={fmtStrike(stats.mp || 0)} tone="terra" />
        <Stat label="P/C OI" value={Number.isFinite(stats.pcr.oi) ? stats.pcr.oi.toFixed(2) : "–"} />
        <Stat label="Call OI" value={fmtCompact(stats.pcr.callOi)} tone="up" />
        <Stat label="Put OI" value={fmtCompact(stats.pcr.putOi)} tone="down" />
        <Stat label="Venues" value={venueCount ? `${venueCount}${venueCount > 1 ? " · best bid/ask" : ""}` : "–"} tone="muted" />
      </StatRow>
      <div className="min-h-0 flex-1">
        <PanelState loading={loading && !data} error={error} empty={!rows.length} emptyText={`No ${panel.base} options on the selected venues`}>
          <div ref={scroller} className="h-full overflow-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wide text-faint">
                <tr className="border-b border-line">
                  <th colSpan={left.length} className="py-1 text-center font-medium text-up/80">Calls</th>
                  <th className="px-2" />
                  <th colSpan={right.length} className="py-1 text-center font-medium text-down/80">Puts</th>
                </tr>
                <tr className="border-b border-line">
                  {left.map((c) => (
                    <th key={`lh-${c.id}`} title={c.title} className="px-1.5 py-1 text-right font-medium">{c.label}</th>
                  ))}
                  <th className="bg-raised px-2 py-1 text-center font-medium text-muted">Strike</th>
                  {right.map((c) => (
                    <th key={`rh-${c.id}`} title={c.title} className="px-1.5 py-1 text-right font-medium">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const next = rows[i + 1];
                  const atmLine = next && r.strike <= F && next.strike > F;
                  const isAtm = allRows[atmIdx]?.strike === r.strike;
                  return (
                    <Fragment key={r.strike}>
                      <tr ref={isAtm ? atmRef : undefined} className="h-[22px] border-b border-line/60 hover:bg-white/[0.03]">
                        {left.map((c, j) => cell(r, "call", c, j))}
                        <td className={`num bg-raised px-2 text-center font-semibold ${isAtm ? "text-terra" : "text-text"}`}>{fmtStrike(r.strike)}</td>
                        {right.map((c, j) => cell(r, "put", c, j))}
                      </tr>
                      {atmLine && (
                        <tr>
                          <td colSpan={left.length + right.length + 1} className="h-0 p-0">
                            <div className="relative h-px bg-terra/70">
                              <span className="num absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-terra px-1.5 text-[10px] font-semibold text-black">
                                {fmtPrice(F)}
                              </span>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </PanelState>
      </div>
      {selected && sel && <ContractDetail hiddenColumns={columns.filter((c) => !visible.includes(c.id))} q={selected} channel={panel.channel} onClose={() => setSel(null)} />}
    </div>
  );
}

function ContractDetail({ q, channel, onClose, hiddenColumns }: { hiddenColumns: Col[]; q: AggQuote; channel: ReturnType<typeof useOptionsPanel>["channel"]; onClose: () => void }) {
  const [historyVenue, setHistoryVenue] = useState("deribit");
  const histQuote = q.quotes.find((x) => x.venue === historyVenue) ??
    q.quotes.find((x) => x.venue !== "bybit") ?? q.quotes[0];
  const partial = histQuote?.venue === "bybit";
  const histId = histQuote?.instrumentId;
  const [hist, setHist] = useState<{ id: string; data: Candle[]; cached?: boolean; error?: string } | null>(null);
  useEffect(() => {
    if (!histId) return;
    let alive = true;
    const load = () => fetchHistory<Candle>({ kind: "ohlc", instrument: histId, res: "1h", limit: 24 * 14 })
      .then((r) => alive && setHist({ id: histId, data: r.data, cached: r.source === "cache" }))
      .catch((e) => alive && setHist({ id: histId, data: [], error: (e as Error).message }));
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 120000);
    return () => {
      clearInterval(timer);
      alive = false;
    };
  }, [histId]);
  const bars = hist && hist.id === histId ? hist : null;
  const err = bars?.error;
  const inverse = histQuote?.venue === "okx" ? !histQuote.instrumentId.includes("-USD_UM-") : histQuote?.venue === "deribit" && !histQuote.instrumentId.includes("_USDC");
  const best = q.quotes.reduce((a, b) => (b.openInterest > a.openInterest ? b : a), q.quotes[0]);
  const add = (qty: number) => {
    // Keep the strategy contract tied to the venue supplying the entry quote.
    const venue = qty > 0 ? q.askVenue : q.bidVenue;
    const side = qty > 0 ? "ask" : "bid";
    const source = q.quotes.find((x) => x.venue === venue && x[side] === q[side]) ?? best;
    sendLeg(channel, {
      instrumentId: source.instrumentId,
      venue: source.venue,
      base: source.base,
      expiry: q.expiry,
      strike: q.strike,
      optionType: q.optionType,
      qty,
      entry: q[side] ?? source.mark,
      iv: source.markIv,
    });
  };
  return (
    <div className="flex h-[150px] shrink-0 flex-col overflow-auto border-t border-line @min-[490px]:flex-row">
      <div className="flex h-[149px] w-full @min-[490px]:w-[300px] shrink-0 flex-col gap-1 overflow-auto border-r border-line p-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold">
            {best.base} {fmtExpiry(q.expiry)} {fmtStrike(q.strike)} <span className={q.optionType === "call" ? "text-up" : "text-down"}>{q.optionType === "call" ? "C" : "P"}</span>
          </span>
          <button onClick={() => add(1)} className="ml-auto flex h-5 items-center gap-0.5 rounded bg-up-soft px-1.5 text-[11px] text-up hover:brightness-125" title="Add long leg to strategy">
            <Plus size={10} /> Buy
          </button>
          <button onClick={() => add(-1)} className="flex h-5 items-center gap-0.5 rounded bg-down-soft px-1.5 text-[11px] text-down hover:brightness-125" title="Add short leg to strategy">
            <Plus size={10} /> Sell
          </button>
          <button onClick={onClose} className="text-faint hover:text-text"><X size={13} /></button>
        </div>
        {hiddenColumns.length > 0 && (
          <div className="num flex flex-wrap gap-x-3 text-[11px]">
            {hiddenColumns.map((c) => (
              <span key={c.id} title={c.title}><span className="text-muted">{c.label}</span> {c.get(q)}</span>
            ))}
          </div>
        )}
        <table className="w-full text-[11px]">
          <thead className="text-faint">
            <tr><th className="text-left font-normal">Venue</th><th className="text-right font-normal">Bid</th><th className="text-right font-normal">Ask</th><th className="text-right font-normal">IV</th><th className="text-right font-normal">OI</th></tr>
          </thead>
          <tbody>
            {q.quotes.map((x) => (
              <tr key={x.instrumentId}>
                <td>
                  <button type="button" title={`Show ${VENUE_LABEL[x.venue]} price history`}
                    aria-pressed={histId === x.instrumentId} onClick={() => setHistoryVenue(x.venue)}
                    className="flex items-center gap-1 text-muted hover:text-text hover:underline aria-pressed:text-terra">
                    <span className="size-1.5 rounded-full" style={{ background: VENUE_COLOR[x.venue] }} />
                    {VENUE_LABEL[x.venue]}
                  </button>
                </td>
                <td className={`num text-right ${q.bidVenue === x.venue ? "text-up" : "text-muted"}`}>{fmtPrice(x.bid)}</td>
                <td className={`num text-right ${q.askVenue === x.venue ? "text-down" : "text-muted"}`}>{fmtPrice(x.ask)}</td>
                <td className="num text-right">{fmtIv(x.markIv)}</td>
                <td className="num text-right text-muted">{fmtCompact(x.openInterest)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="h-[149px] min-w-0 shrink-0 @min-[490px]:flex-1 p-1">
        {!histQuote ? (
          <div className="flex h-full items-center justify-center text-[11px] text-faint">Price history unavailable</div>
        ) : err ? (
          <div className="flex h-full items-center justify-center text-[11px] text-faint">{err}</div>
        ) : !bars ? (
          <div className="flex h-full items-center justify-center text-[11px] text-faint">Loading history…</div>
        ) : !bars.data.length ? (
          <div className="flex h-full items-center justify-center text-[11px] text-faint">{partial ? "No recent Bybit prints available" : "No trades in the last 14 days"}</div>
        ) : (
          <Plot
            xType="time"
            legend
            series={[
              {
                id: "close",
                label: partial ? `Bybit · ${bars.cached ? "cached " : ""}hourly closes ($) · partial` : `${VENUE_LABEL[histQuote.venue]} close${inverse ? ` (${histQuote.base})` : " ($)"}`,
                color: C.terra,
                type: partial ? "scatter" : "area",
                data: bars.data.map((c) => ({ x: c.time, y: c.close })),
              },
            ]}
            yFormat={(v) => (inverse ? v.toFixed(4) : fmtPrice(v))}
            xFormat={(v) => new Date(v).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          />
        )}
      </div>
    </div>
  );
}
