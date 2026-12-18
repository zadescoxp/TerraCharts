"use client";

import { useCallback } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { ChannelDot } from "@/panels/common/PanelToolbar";
import { useChain, useNow, useUnderlyings } from "../client/data";
import { fmtAgo, fmtDte, fmtExpiry, VENUE_COLOR, VENUE_LABEL } from "../format";
import { OPTION_VENUES, type OptionVenue } from "../types";

/** Params every options panel persists. */
export interface OptionsParams {
  channel: LinkChannel;
  /** Venue filter; empty/undefined = all venues (aggregate). */
  venues?: OptionVenue[];
  [k: string]: unknown;
}

/** Channel, underlying and venue filter for an options panel. */
export function useOptionsPanel<P extends OptionsParams>({ params, updateParams }: Pick<PanelProps<P>, "params" | "updateParams">) {
  const channel = (params.channel ?? "terra") as LinkChannel;
  const base = useWorkspace((s) => s.optionsUnderlying[channel]) ?? "BTC";
  const setUnderlying = useWorkspace((s) => s.setOptionsUnderlying);
  const setBase = useCallback((b: string) => setUnderlying(channel, b), [channel, setUnderlying]);
  const setChannel = useCallback((c: LinkChannel) => updateParams({ channel: c } as Partial<P>), [updateParams]);
  const venues = params.venues?.length ? params.venues : undefined;
  const setVenues = useCallback((v: OptionVenue[] | undefined) => updateParams({ venues: v } as Partial<P>), [updateParams]);
  return { channel, setChannel, base, setBase, venues, setVenues };
}

export function BaseSelect({ base, onChange }: { base: string; onChange: (b: string) => void }) {
  const u = useUnderlyings();
  const list = u.data?.length ? u.data : [{ base: "BTC", venues: [] }, { base: "ETH", venues: [] }, { base: "SOL", venues: [] }];
  const has = list.some((x) => x.base === base);
  return (
    <select
      value={base}
      onChange={(e) => onChange(e.target.value)}
      title="Underlying (shared by panels on this link channel)"
      className="h-7 cursor-pointer rounded-md bg-transparent px-1.5 text-[13px] font-semibold text-text outline-none hover:bg-white/5"
    >
      {!has && <option value={base}>{base}</option>}
      {list.map((x) => (
        <option key={x.base} value={x.base} className="bg-raised">
          {x.base}
        </option>
      ))}
    </select>
  );
}

/** Venue toggles. No selection = all venues aggregated. */
export function VenueChips({
  base,
  venues,
  onChange,
}: {
  base: string;
  venues?: OptionVenue[];
  onChange: (v: OptionVenue[] | undefined) => void;
}) {
  const chain = useChain(base);
  const st = chain.data?.venues ?? {};
  const avail = OPTION_VENUES.filter((v) => st[v]);
  const list = avail.length ? avail : OPTION_VENUES;
  const active = (v: OptionVenue) => !venues || venues.includes(v);
  return (
    <div className="flex items-center gap-0.5">
      {list.map((v) => {
        const s = st[v];
        const on = active(v);
        return (
          <button
            key={v}
            title={s ? (s.ok ? `${VENUE_LABEL[v]}: ${s.count} contracts` : `${VENUE_LABEL[v]} unavailable: ${s.error}`) : VENUE_LABEL[v]}
            onClick={(e) => {
              if (e.altKey || e.metaKey) return onChange([v]); // solo
              const cur = venues ?? list;
              const next = on ? cur.filter((x) => x !== v) : [...cur, v];
              onChange(next.length === 0 || next.length === list.length ? undefined : next);
            }}
            className={`flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] ${on ? "bg-white/6 text-text" : "text-faint hover:text-muted"}`}
          >
            <span
              className="size-1.5 rounded-full"
              style={{ background: s && !s.ok ? "var(--color-down)" : on ? VENUE_COLOR[v] : "var(--color-faint)" }}
            />
            {VENUE_LABEL[v]}
          </button>
        );
      })}
    </div>
  );
}

export function OptionsToolbar({
  panel,
  children,
  right,
  showVenues = true,
}: {
  panel: ReturnType<typeof useOptionsPanel>;
  children?: React.ReactNode;
  right?: React.ReactNode;
  showVenues?: boolean;
}) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-1.5 [scrollbar-width:none]">
      <ChannelDot channel={panel.channel} onChange={panel.setChannel} />
      <BaseSelect base={panel.base} onChange={panel.setBase} />
      {showVenues && <VenueChips base={panel.base} venues={panel.venues} onChange={panel.setVenues} />}
      {children}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">{right}</div>
    </div>
  );
}

/** "Live · 4s ago" / "Stale" / spinner for the chain. */
export function LiveBadge({ updated, loading, error, onRefresh }: { updated?: number; loading?: boolean; error?: string; onRefresh?: () => void }) {
  const now = useNow(1000);
  const stale = !!updated && now - updated > 45_000;
  return (
    <button
      onClick={onRefresh}
      title={error ? `Last refresh failed: ${error}` : "Refresh"}
      className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-faint hover:bg-white/5 hover:text-muted"
    >
      {loading && !updated ? (
        <Loader2 size={11} className="animate-spin" />
      ) : (
        <span className={`size-1.5 rounded-full ${error || stale ? "bg-amber" : "bg-up"}`} />
      )}
      <span className="num">{updated ? fmtAgo(updated, now) : "loading"}</span>
      <RefreshCw size={10} className="opacity-60" />
    </button>
  );
}

export function PanelState({
  loading,
  error,
  empty,
  emptyText = "No data",
  children,
}: {
  loading?: boolean;
  error?: string;
  empty?: boolean;
  emptyText?: string;
  children: React.ReactNode;
}) {
  if (loading)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-xs text-faint">
        <Loader2 size={14} className="animate-spin" /> Loading…
      </div>
    );
  if (error && empty)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-muted">
        <AlertTriangle size={16} className="text-amber" />
        <span>Could not load data</span>
        <span className="max-w-[320px] text-faint">{error}</span>
      </div>
    );
  if (empty) return <div className="flex h-full items-center justify-center p-4 text-center text-xs text-faint">{emptyText}</div>;
  return <>{children}</>;
}

export function Stat({ label, value, tone, title }: { label: string; value: React.ReactNode; tone?: "up" | "down" | "terra" | "muted"; title?: string }) {
  const c = tone === "up" ? "text-up" : tone === "down" ? "text-down" : tone === "terra" ? "text-terra" : tone === "muted" ? "text-muted" : "text-text";
  return (
    <div className="flex min-w-0 flex-col leading-tight" title={title}>
      <span className="text-[10px] uppercase tracking-wide text-faint">{label}</span>
      <span className={`num truncate text-[13px] font-medium ${c}`}>{value}</span>
    </div>
  );
}

export function StatRow({ children }: { children: React.ReactNode }) {
  return <div className="flex shrink-0 items-center gap-5 overflow-x-auto border-b border-line px-3 py-1.5 [scrollbar-width:none]">{children}</div>;
}

/** Horizontal expiry tabs. `value` null = "All". */
export function ExpiryTabs({
  expiries,
  value,
  onChange,
  allowAll,
}: {
  expiries: number[];
  value: number | null;
  onChange: (e: number | null) => void;
  allowAll?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 py-1 [scrollbar-width:thin]">
      {allowAll && (
        <button
          onClick={() => onChange(null)}
          className={`h-6 shrink-0 rounded-md px-2 text-[11px] ${value === null ? "bg-terra-soft text-terra" : "text-muted hover:bg-white/5 hover:text-text"}`}
        >
          All
        </button>
      )}
      {expiries.map((e) => (
        <button
          key={e}
          onClick={() => onChange(e)}
          className={`flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] ${value === e ? "bg-terra-soft text-terra" : "text-muted hover:bg-white/5 hover:text-text"}`}
        >
          <span className="font-medium">{fmtExpiry(e)}</span>
          <span className="num text-faint">{fmtDte(e)}</span>
        </button>
      ))}
    </div>
  );
}

export function MiniSeg<T extends string>({ value, options, onChange, labels }: { value: T; options: readonly T[]; onChange: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  return (
    <div className="flex items-center rounded-md bg-white/3 p-0.5">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className={`h-5 rounded px-1.5 text-[11px] ${o === value ? "bg-white/10 text-text" : "text-muted hover:text-text"}`}
        >
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
}

/** Pick a valid expiry: keep the saved one if it still exists, else the first ≥ minDays out. */
export function pickExpiry(expiries: number[], saved: number | null | undefined, minDays = 1, now = Date.now()) {
  if (saved && expiries.includes(saved)) return saved;
  return expiries.find((e) => e - now > minDays * 864e5) ?? expiries[0] ?? null;
}
