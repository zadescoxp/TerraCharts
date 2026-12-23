"use client";

import { useEffect, useRef, useState } from "react";
import { BellIcon, BellPlus, ChevronDown, Pause, Play, Settings2, Trash2, X } from "lucide-react";
import { registerCommand } from "@/core/commands";
import { useGuest } from "@/core/entitlements";
import { openSettings } from "@/core/settingsDialog";
import type { Instrument } from "@/core/types";
import { useWorkspace } from "@/core/workspace";
import { useInstrument } from "@/data/instruments";
import { AssetLogo, VENUE_LABEL } from "@/data/logos";
import { useLiveTickers, useTicker } from "@/data/live/tickers";
import { fmtPct, fmtPrice } from "@/panels/market-watch/shared";
import { Modal, cx } from "@/panels/chart/ui";
import { usePalette } from "@/shell/palette";
import { startAlerts } from "./engine";
import { MAX_ALERTS, holds, type Alert, type AlertMetric } from "./logic";
import {
  addAlert, alertText, isUnseen, markSeen, openAlertForm, pauseAlert, removeAlert, resumeAlert, useAlertForm, useAlerts,
} from "./store";

const when = (ms: number) =>
  new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** Runs the alert watcher and shows alerts that went off. Mounted once. */
export function Alerts() {
  const guest = useGuest();
  const unseen = useAlerts().filter((a) => !guest && isUnseen(a)).sort((a, b) => b.firedAt! - a.firedAt!);
  const form = useAlertForm((s) => s.instrumentId);

  useEffect(() => (guest ? undefined : startAlerts()), [guest]);
  useEffect(
    () =>
      registerCommand({
        id: "alerts.create", group: "General", title: "Create alert…", icon: BellPlus, shortcut: "A",
        keywords: ["notify", "price alert", "alarm"], run: () => openAlertForm(),
      }),
    [],
  );

  return (
    <>
      {unseen.length > 0 && (
        <div role="alert" aria-label="Alerts that went off" className="fixed bottom-[calc(2.5rem+var(--dock-h,0px))] right-4 z-[96] flex w-80 flex-col gap-2 phone:bottom-[calc(5rem+var(--dock-h,0px))] phone:left-4 phone:w-auto">
          {unseen.slice(0, 3).map((a) => (
            <div key={a.id} className="sheet flex items-start gap-3 p-3">
              <Logo a={a} size={28} />
              <button className="min-w-0 flex-1 text-left" onClick={() => (show(a.instrumentId), markSeen(a.id))} title="Show on chart">
                <span className="block text-[13px] font-semibold">{a.label}</span>
                <span className="block text-[12px] text-muted">{alertText(a, true)}</span>
                {a.note && <span className="block truncate text-[12px] text-muted">{a.note}</span>}
                <span className="block text-[11px] text-faint">{when(a.firedAt!)}</span>
              </button>
              <button onClick={() => markSeen(a.id)} aria-label="Dismiss alert" className="text-faint hover:text-text">
                <X size={15} />
              </button>
            </div>
          ))}
          {unseen.length > 3 && (
            <button onClick={() => markSeen()} className="sheet px-3 py-2 text-[12px] text-muted hover:text-text">
              Dismiss all {unseen.length}
            </button>
          )}
        </div>
      )}
      {form && <AlertForm key={form} instrumentId={form} />}
    </>
  );
}

const show = (id: string) => useWorkspace.getState().setChannelInstrument("terra", id);

function Logo({ a, size = 20 }: { a: Alert; size?: number }) {
  const inst = useWorkspace((s) => s.instruments[a.instrumentId]);
  return <AssetLogo inst={inst} base={a.label.split("-")[0]} size={size} />;
}

/** Bell in the top bar with the list of alerts. */
export function AlertsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const alerts = useAlerts().filter((a) => !a.deleted);
  const unseen = alerts.filter(isUnseen).length;
  const on = alerts.filter((a) => a.status === "active");
  const off = alerts.filter((a) => a.status !== "active");

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => {
          setOpen(!open);
          if (!open) markSeen();
        }}
        aria-label={unseen ? `Alerts, ${unseen} new` : "Alerts"}
        title="Alerts"
        aria-expanded={open}
        className="relative flex size-8 phone:size-10 items-center justify-center rounded-lg text-muted hover:bg-white/5 hover:text-text"
      >
        <BellIcon size={16} className="phone:size-5" />
        {unseen > 0 && (
          <span className="num absolute right-0.5 top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-terra px-1 text-[9px] font-semibold text-white">
            {unseen}
          </span>
        )}
      </button>
      {open && (
        <div className="sheet absolute right-0 top-9 z-50 w-[340px] p-1.5 phone:fixed phone:inset-x-2 phone:top-13 phone:w-auto">
          <div className="flex items-center gap-1 py-1 pl-2.5 pr-1">
            <span className="text-[13px] font-semibold">Alerts</span>
            <button
              onClick={() => (setOpen(false), openSettings("alerts"))}
              aria-label="Alert settings"
              title="Alert settings"
              className="ml-auto flex size-7 items-center justify-center rounded-md text-muted hover:bg-white/6 hover:text-text"
            >
              <Settings2 size={14} />
            </button>
            <button onClick={() => (setOpen(false), openAlertForm())} className="btn-primary h-7 rounded-md px-2.5 text-[12px] font-medium">
              New alert
            </button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {!alerts.length && (
              <p className="px-2.5 py-5 text-[12px] leading-relaxed text-muted">
                Get told when a price, its 24h change or its funding rate reaches a level you choose.
              </p>
            )}
            {on.map((a) => <Row key={a.id} a={a} />)}
            {off.length > 0 && <div className="px-2.5 pb-1 pt-3 text-[11px] text-faint">Finished and paused</div>}
            {off.map((a) => <Row key={a.id} a={a} />)}
          </div>
          <p className="border-t border-line px-2.5 pb-1 pt-2 text-[11px] text-faint">
            Prices are watched while TerraCharts is open. Price levels reached while it was closed show up when you return.
          </p>
        </div>
      )}
    </div>
  );
}

function Row({ a }: { a: Alert }) {
  const inst = useWorkspace((s) => s.instruments[a.instrumentId]);
  const last = useTicker(a.instrumentId)?.last;
  const active = a.status === "active";
  const btn = "flex size-6 items-center justify-center rounded-md text-faint hover:bg-white/8 hover:text-text";
  return (
    <div className="group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-white/4">
      <Logo a={a} />
      <button className="min-w-0 flex-1 text-left" onClick={() => show(a.instrumentId)} title={a.note || "Show on chart"}>
        <span className={cx("block truncate text-[13px]", !active && "text-muted")}>
          {a.label} {inst && <span className="text-[11px] text-faint">{VENUE_LABEL[inst.venue]}</span>}
        </span>
        <span className="block truncate text-[12px] text-muted">{alertText(a)}</span>
        <span className="num block truncate text-[11px] text-faint">
          {a.firedAt ? `Went off ${when(a.firedAt)}` : a.status === "paused" ? "Paused" : last ? `Now ${fmtPrice(last, inst?.pricePrecision)}` : "Waiting for a price"}
          {a.repeat && ", repeats"}
        </span>
      </button>
      <button className={btn} onClick={() => (active ? pauseAlert : resumeAlert)(a.id)} aria-label={active ? "Pause alert" : "Turn alert on"} title={active ? "Pause" : "Turn on"}>
        {active ? <Pause size={13} /> : <Play size={13} />}
      </button>
      <button className={btn} onClick={() => removeAlert(a.id)} aria-label="Delete alert" title="Delete">
        <Trash2 size={13} />
      </button>
    </div>
  );
}

const METRICS: [AlertMetric, string][] = [["price", "Price"], ["change24h", "24h change"], ["funding", "Funding rate"]];

function AlertForm({ instrumentId: initial }: { instrumentId: string }) {
  const [id, setId] = useState(initial);
  const inst = useInstrument(id);
  const ticker = useTicker(id);
  useLiveTickers([id]);
  const count = useAlerts().filter((a) => !a.deleted).length;
  const [metric, setMetric] = useState<AlertMetric>("price");
  const [op, setOp] = useState<Alert["op"]>("above");
  const [text, setText] = useState("");
  const [repeat, setRepeat] = useState(false);
  const [note, setNote] = useState("");
  const close = () => useAlertForm.setState({ instrumentId: null });

  const isPrice = metric === "price";
  const now = isPrice ? ticker?.last : ticker?.[metric];
  const typed = text.trim() === "" ? NaN : Number(text.replace(/,/g, ""));
  const value = isPrice ? typed : typed / 100;
  // A price level is either above or below the market, so it needs no extra question.
  const direction = isPrice ? (now !== undefined && value < now ? "below" : "above") : op;
  const already = now !== undefined && Number.isFinite(value) && holds({ op: direction, value }, now);
  const problem =
    count >= MAX_ALERTS ? `You have ${MAX_ALERTS} alerts. Delete one to add another.`
    : text && !Number.isFinite(typed) ? "Enter a number."
    : isPrice && typed <= 0 ? "Enter a price above zero."
    : already ? "It is already there. Choose another level."
    : "";
  const ready = !!inst && Number.isFinite(value) && now !== undefined && !problem;
  const field = "h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[13px] outline-none focus:border-terra";

  const save = () => {
    if (!ready) return;
    addAlert({ instrumentId: id, label: inst.label, metric, op: direction, value, repeat, note: note.trim().slice(0, 140) });
    close();
  };

  return (
    <Modal open onClose={close} title="New alert" width={420}>
      <form className="space-y-4 p-4" onSubmit={(e) => (e.preventDefault(), save())}>
        <button
          type="button"
          onClick={() => usePalette.getState().pickInstrument((i: Instrument) => (setId(i.id), setText("")), ["perp", "future"])}
          className="flex w-full items-center gap-3 rounded-lg border border-line-strong bg-surface px-3 py-2 text-left hover:bg-white/4"
        >
          <AssetLogo inst={inst} base="?" size={26} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold">{inst?.label ?? "Choose a market"}</span>
            <span className="block text-[11px] text-muted">{inst && VENUE_LABEL[inst.venue]}</span>
          </span>
          <span className="num text-right text-[13px]">
            {now === undefined ? "" : isPrice ? fmtPrice(now, inst?.pricePrecision) : fmtPct(now, metric === "funding" ? 4 : 2)}
          </span>
          <ChevronDown size={14} className="text-faint" />
        </button>

        <div role="radiogroup" aria-label="Watch" className="flex rounded-lg bg-surface p-0.5">
          {METRICS.map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={metric === m}
              onClick={() => (setMetric(m), setText(""))}
              className={cx("h-7 flex-1 rounded-md text-[12px]", metric === m ? "bg-white/10 text-text" : "text-muted hover:text-text")}
            >
              {label}
            </button>
          ))}
        </div>

        <div>
          <div className="flex gap-2">
            {!isPrice && (
              <select aria-label="Direction" value={op} onChange={(e) => setOp(e.target.value as Alert["op"])} className={cx(field, "w-32 shrink-0")}>
                <option value="above">Goes above</option>
                <option value="below">Goes below</option>
              </select>
            )}
            <div className="relative flex-1">
              <input
                autoFocus
                inputMode="decimal"
                aria-label={isPrice ? "Price" : "Percent"}
                placeholder={isPrice ? "Price" : metric === "funding" ? "0.05" : "5"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={cx(field, "num")}
              />
              {!isPrice && <span className="absolute right-3 top-2 text-[13px] text-faint">%</span>}
            </div>
          </div>
          {isPrice && now !== undefined && (
            <div className="mt-2 flex gap-1.5">
              {[-5, -2, -1, 1, 2, 5].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setText((now * (1 + p / 100)).toFixed(inst?.pricePrecision ?? 2))}
                  className="num h-6 flex-1 rounded-md bg-white/5 text-[11px] text-muted hover:bg-white/10 hover:text-text"
                >
                  {p > 0 ? "+" : "−"}{Math.abs(p)}%
                </button>
              ))}
            </div>
          )}
          <p className={cx("mt-2 min-h-4 text-[12px]", problem ? "text-amber" : "text-muted")}>
            {problem || (Number.isFinite(value) && inst ? `${alertText({ metric, op: direction, value, instrumentId: id })}.` : "")}
          </p>
        </div>

        <input aria-label="Note" placeholder="Note (optional)" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} className={field} />
        <label className="flex items-center gap-2 text-[12px] text-muted">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} className="size-4 accent-[var(--color-terra)]" />
          Alert me every time, not just once
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className="h-8 rounded-lg px-3 text-[13px] text-muted hover:text-text">Cancel</button>
          <button disabled={!ready} className="btn-primary h-8 rounded-lg px-3.5 text-[13px] font-semibold disabled:opacity-40">Create alert</button>
        </div>
      </form>
    </Modal>
  );
}
