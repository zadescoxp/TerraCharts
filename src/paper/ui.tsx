"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ArrowLeftRight, Bot, X } from "lucide-react";
import { registerCommand } from "@/core/commands";
import { GATES_ENABLED, useEntitlements } from "@/core/entitlements";
import type { Instrument } from "@/core/types";
import { toggleDock, useDocks } from "@/core/docks";
import { openPanel, useWorkspace } from "@/core/workspace";
import { subscribeTicker, useTickers } from "@/data/live/tickers";
import { AssetLogo } from "@/data/logos";
import { cx } from "@/panels/chart/ui";
import { startPaper } from "./engine";
import { BOUNDS, DEFAULT_START, openPnl, type Entry, type Order } from "./logic";
import { getConfig, getPaper, openPaper, paperOwner, startAccount, stateOf, useAllAlgos, usePaper } from "./store";
import { entryText, money, typed } from "./text";

export const field =
  "h-8 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] outline-none focus:border-terra phone:h-10 phone:text-[16px]";

/** Runs paper trading and says when an order, stop or algo trades. Mounted once. */
export function PaperTrading() {
  const allowed = useEntitlements((s) => s.resolved && (s.signedIn || !GATES_ENABLED));
  const userId = useEntitlements((s) => s.user?.id);
  useEffect(() => (allowed ? startPaper() : undefined), [allowed, userId]);
  useEffect(() => {
    const offs = [
      registerCommand({
        id: "paper.trade", group: "General", title: "Paper trade this market", icon: ArrowLeftRight, keywords: ["practice", "demo", "simulate", "buy", "sell", "order"],
        run: () => openPaper(),
      }),
      registerCommand({
        id: "paper.algo", group: "General", title: "Build an algo", icon: Bot, keywords: ["bot", "automate", "strategy", "backtest", "test"],
        run: () => openPanel("algos", { view: "build" }),
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);
  return <Notices />;
}

/** Opens the two docks from the status bar, and shows how open trades are doing. */
export function DockButtons() {
  const bottom = useDocks((s) => s.bottom.open), side = useDocks((s) => s.side.open);
  const { paper, positions, open } = useAccount();
  const running = useAllAlgos().filter((a) => !a.deleted && a.status === "running").length;
  const button = (on: boolean) => cx("flex h-5 items-center gap-1.5 rounded-md px-2 hover:bg-white/6 hover:text-text", on && "bg-terra-soft text-terra");
  return (
    <span className="ml-auto flex items-center gap-1 phone:hidden">
      <button aria-pressed={bottom} onClick={() => toggleDock("bottom", () => openPaper())} className={button(bottom)}>
        <ArrowLeftRight size={12} /> Paper trading
        {!!paper.account && positions.length > 0 && <span className={cx("num", (open ?? 0) > 0 ? "text-up" : (open ?? 0) < 0 && "text-down")}>{money(open, true)}</span>}
      </button>
      <button aria-pressed={side} onClick={() => toggleDock("side", () => openPanel("algos"))} className={button(side)}>
        <Bot size={12} /> Algos
        {running > 0 && <span className="num text-text">{running} running</span>}
      </button>
    </span>
  );
}

interface Notice {
  id: string;
  instrumentId: string;
  label: string;
  entry?: Entry;
  text?: string;
}
const SHOW_MS = 9_000;

/** New trades nobody clicked for: resting orders, stops, targets, liquidations and algos. */
function Notices() {
  const { account, ledger, orders } = usePaper();
  const seen = useRef<{ owner?: string; account?: string; ids: Set<string>; open: Set<string> } | null>(null);
  const [list, setList] = useState<Notice[]>([]);
  const instruments = useWorkspace((s) => s.instruments);

  useEffect(() => {
    const before = seen.current;
    const now = { owner: paperOwner(), account: account?.id, ids: new Set(ledger.map((e) => e.id)), open: new Set(orders.filter((o) => o.status === "open").map((o) => o.id)) };
    seen.current = now;
    if (!before || before.owner !== now.owner || before.account !== now.account || !getConfig().notify) return;
    const trades = ledger.filter((e: Entry) => e.kind === "fill" && !before.ids.has(e.id) && e.why !== "market" && e.why !== "removed");
    const dropped = orders.filter((o: Order) => before.open.has(o.id) && o.status === "cancelled" && o.note);
    const news: Notice[] = [
      ...trades.map((e) => ({ id: e.id, instrumentId: e.instrumentId, label: e.label, entry: e })),
      ...dropped.map((o) => ({ id: o.id, instrumentId: o.instrumentId, label: o.label, text: `Order cancelled: ${o.note!.toLowerCase()}` })),
    ];
    if (news.length) setList((l) => [...news.reverse(), ...l].slice(0, 20));
  }, [account, ledger, orders]);

  useEffect(() => {
    if (!list.length) return;
    const t = setTimeout(() => setList([]), SHOW_MS);
    return () => clearTimeout(t);
  }, [list]);

  if (!list.length) return null;
  return (
    <div role="status" aria-label="Paper trades" className="fixed bottom-[calc(2.5rem+var(--dock-h,0px))] left-4 z-[95] flex w-80 flex-col gap-2 phone:bottom-auto phone:right-4 phone:top-14 phone:w-auto">
      {list.slice(0, 3).map((n) => (
        <div key={n.id} className="sheet flex items-start gap-3 p-3">
          <MarketLogo id={n.instrumentId} label={n.label} size={28} />
          <button className="min-w-0 flex-1 text-left" onClick={() => (openPaper(n.instrumentId), setList([]))} title="Show paper trading">
            <span className="block text-[13px] font-semibold">{n.label} <span className="font-normal text-faint">paper</span></span>
            <span className="num block text-[12px] text-muted">{n.entry ? entryText(n.entry, instruments[n.instrumentId]?.pricePrecision) : n.text}</span>
          </button>
          <button onClick={() => setList((l) => l.filter((x) => x !== n))} aria-label="Dismiss" className="text-faint hover:text-text">
            <X size={15} />
          </button>
        </div>
      ))}
      {list.length > 3 && <div className="sheet px-3 py-2 text-[12px] text-muted">and {list.length - 3} more in the history</div>}
    </div>
  );
}

export function MarketLogo({ id, label, size = 18 }: { id: string; label: string; size?: number }) {
  const inst = useWorkspace((s) => s.instruments[id]);
  return <AssetLogo inst={inst} base={label.split("-")[0]} size={size} />;
}

/** Live last prices for some markets, by id. */
export function usePrices(ids: string[]): Record<string, number | undefined> {
  const loaded = useWorkspace((s) => ids.filter((id) => s.instruments[id]).join(","));
  useEffect(() => {
    const { instruments } = useWorkspace.getState();
    const offs = loaded.split(",").filter(Boolean).map((id) => subscribeTicker(instruments[id]));
    return () => offs.forEach((off) => off());
  }, [loaded]);
  return useTickers(useShallow((s) => Object.fromEntries(ids.map((id) => [id, s.byId[id]?.last]))));
}

/** Everything the paper trading windows show, with live prices. */
export function useAccount() {
  const paper = usePaper();
  const state = stateOf(paper);
  const positions = useMemo(() => Object.values(state.positions).sort((a, b) => b.openedAt - a.openedAt), [state]);
  const prices = usePrices([...new Set(positions.map((p) => p.instrumentId))]);
  const pnl = positions.map((p) => (prices[p.instrumentId] ? openPnl(p, prices[p.instrumentId]!) : undefined));
  /** Undefined until every open position has a price. */
  const open = pnl.every((v) => v !== undefined) ? pnl.reduce<number>((n, v) => n + v!, 0) : undefined;
  return { paper, state, positions, prices, open, value: open === undefined ? undefined : state.cash + open };
}

export function useBookName() {
  const algos = useAllAlgos();
  return (book: string) => (book ? (algos.find((a) => a.id === book)?.name ?? "Deleted algo") : "By hand");
}

/** Shown until the person has a paper account. */
export function StartCard({ text }: { text: string }) {
  const [start, setStart] = useState(String(DEFAULT_START));
  const value = typed(start);
  const [lo, hi] = BOUNDS.start;
  const ok = value >= lo && value <= hi;
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto p-6">
      <form
        className="w-full max-w-[300px]"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) startAccount(value);
        }}
      >
        <h3 className="text-[15px] font-semibold">Practise with live prices</h3>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">{text} The money is pretend and nothing reaches an exchange.</p>
        <label className="mt-4 block text-[12px] text-muted">
          Starting balance in dollars
          <input inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} className={cx(field, "num mt-1.5 text-text")} />
        </label>
        <p className="mt-1.5 min-h-4 text-[12px] text-amber">{ok ? "" : `Enter an amount from ${money(lo)} to ${money(hi)}.`}</p>
        <button disabled={!ok} className="btn-primary mt-1.5 h-9 w-full rounded-lg text-[13px] font-semibold disabled:opacity-40">Start paper trading</button>
      </form>
    </div>
  );
}

/** Segmented control for a form. `tones` colours buy and sell. */
export function Choice<T extends string>({ label, value, options, onChange, tones }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  tones?: Partial<Record<T, string>>;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-surface p-0.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          onClick={() => onChange(v)}
          className={cx("h-7 flex-1 whitespace-nowrap rounded-md px-1.5 text-[12px] phone:h-9", v === value ? (tones?.[v] ?? "bg-white/10 text-text") : "text-muted hover:text-text")}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Text field for a number with its unit inside. */
export function Num({ label, value, onChange, unit, placeholder, bad, hideLabel, className }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: React.ReactNode;
  placeholder?: string;
  bad?: boolean;
  hideLabel?: boolean;
  className?: string;
}) {
  return (
    <label className={cx("block min-w-0 text-[12px] text-muted", className)}>
      {!hideLabel && <span className="mb-1 block">{label}</span>}
      <span className="relative block">
        <input
          inputMode="decimal"
          aria-label={label}
          aria-invalid={bad || undefined}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cx(field, "num text-text", !!unit && "pr-11", bad && "border-amber")}
        />
        {unit && <span className="absolute inset-y-0 right-2.5 flex items-center text-[12px] text-faint">{unit}</span>}
      </span>
    </label>
  );
}

export const venueOf = (inst: Instrument | undefined, id: string) => inst?.venue ?? id.split(":")[0];
