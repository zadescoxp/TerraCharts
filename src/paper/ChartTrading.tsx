"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "klinecharts";
import { PanelBottomClose, PanelBottomOpen, X } from "lucide-react";
import { create } from "zustand";
import { closeDock, useDocks } from "@/core/docks";
import { useGuest } from "@/core/entitlements";
import { usePhone } from "@/core/phone";
import type { Instrument } from "@/core/types";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { cx, MenuItem, MenuLabel, Popover } from "@/panels/chart/ui";
import { usePaperLevels, type PaperLevel } from "./levels";
import { openPnl, roundQty, waitingAt, type Order, type Position, type Side } from "./logic";
import { cancelOrder, closePosition, getPaper, livePrice, moveOrder, NO_PRICE, openPaper, placeOrder, setLevels, tradable, useConfig, usePaper } from "./store";
import { amount, money, plain, price as fmt, typed } from "./text";
import { usePrices } from "./ui";

const PANE = "candle_pane";
const GROUP = "terra-paper";

// ---------------------------------------------------------------- order size, shared by every chart

const SIZE_KEY = "terra:paper:chart-size";
const useSize = create<{ usd: string | null }>(() => {
  try {
    return { usd: localStorage.getItem(SIZE_KEY) };
  } catch {
    return { usd: null };
  }
});
function setSize(usd: string) {
  useSize.setState({ usd });
  try {
    localStorage.setItem(SIZE_KEY, usd);
  } catch {} // keep it for this visit
}

/** The landing page shows the same chart, without anything of paper trading. */
function usePaperHere(): boolean {
  const guest = useGuest();
  const inTerminal = useWorkspace((s) => !!s.api);
  const { account } = usePaper();
  return !!account && !guest && inTerminal;
}
/** Whether this chart offers buying and selling. */
export function useTradesOnChart(inst: Instrument | undefined): boolean {
  const here = usePaperHere();
  return useConfig().onChart && here && tradable(inst);
}

/** Paper trading on a chart: buy and sell buttons, orders at a price, and lines to drag. */
export function ChartTrading({ chart, inst, channel, busy }: {
  chart: Chart;
  inst: Instrument;
  channel: LinkChannel;
  /** True while a click on the chart belongs to a drawing. */
  busy: () => boolean;
}) {
  const trades = useTradesOnChart(inst);
  const phone = usePhone();
  const levels = usePaperLevels(usePaperHere() ? inst : undefined);
  const cfg = useConfig();
  const start = usePaper().account?.start ?? 0;
  const docked = useDocks((s) => s.bottom.open);
  const last = usePrices(useMemo(() => [inst.id], [inst.id]))[inst.id];
  // A tenth of a small balance, so that the first click can go through.
  const size = useSize((s) => s.usd) ?? plain(Math.min(1000, start / 10), 0);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [menu, setMenu] = useState<{ right: number; top: number; price: number } | null>(null);
  const say = useCallback((text: string, bad = true) => setSaid(text ? { text, bad } : null), []);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 6_000);
    return () => clearTimeout(t);
  }, [said]);

  const priceAt = useCallback(
    (y: number) => {
      const [point] = chart.convertFromPixel([{ x: 0, y }], { paneId: PANE }) as { value?: number }[];
      return Number((point?.value ?? NaN).toFixed(inst.pricePrecision));
    },
    [chart, inst.pricePrecision],
  );

  // ---- where the labels go: on their line, and beside each other when lines are close
  const labels = useRef(new Map<string, { el: HTMLElement; y: number | null }>());
  const layer = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const due = useRef(false);
  const arrange = useCallback(() => {
    if (due.current) return;
    due.current = true;
    // After the chart has drawn every line, but still in the same frame.
    queueMicrotask(() => {
      due.current = false;
      const pane = layer.current && chart.getSize(PANE, "main");
      if (!pane) return;
      if (bar.current) bar.current.style.right = `${(chart.getSize(PANE, "yAxis")?.width ?? 60) + 8}px`;
      const put: { x: number; y: number; w: number; h: number }[] = [];
      for (const { el, y } of labels.current.values()) {
        const off = y === null || y < 0 || y > pane.height;
        el.style.visibility = off ? "hidden" : "visible";
        if (off) continue;
        const w = el.offsetWidth, h = el.offsetHeight;
        let x = 8;
        for (const o of [...put].sort((a, b) => a.x - b.x)) if (Math.abs(o.y - y) < h + 2 && x < o.x + o.w + 4 && x + w > o.x) x = o.x + o.w + 4;
        if (x + w > pane.width) x = 8;
        put.push({ x, y, w, h });
        el.style.transform = `translate(${x}px, ${Math.round(y - h / 2)}px)`;
      }
    });
  }, [chart]);
  useEffect(arrange, [arrange, trades, levels, docked]);

  // ---- a price to order at: the + beside the crosshair, or a right-click
  useEffect(() => {
    if (!trades) return;
    const pane = chart.getDom(PANE, "main");
    const right = (e: MouseEvent) => {
      // A long press on a phone is for reading the crosshair.
      if (busy() || (e as PointerEvent).pointerType === "touch") return;
      setMenu({ right: Math.min(e.clientX, window.innerWidth - 210), top: e.clientY, price: priceAt(e.clientY - pane!.getBoundingClientRect().top) });
    };
    const plus = (data?: unknown) => {
      const y = (data as { crosshair?: { y?: number } } | undefined)?.crosshair?.y;
      if (y === undefined || !pane) return;
      const box = pane.getBoundingClientRect();
      setMenu({ right: box.right - 226, top: box.top + y, price: priceAt(y) });
    };
    pane?.addEventListener("contextmenu", right);
    chart.subscribeAction("onCrosshairFeatureClick", plus);
    return () => {
      pane?.removeEventListener("contextmenu", right);
      chart.unsubscribeAction("onCrosshairFeatureClick", plus);
    };
  }, [chart, trades, busy, priceAt]);

  const order = (side: Side, type: "market" | Order["type"], price?: number) => {
    const now = livePrice(inst.id), usd = typed(size);
    if (!now) return say(NO_PRICE);
    if (!(usd > 0)) return say("Enter a size above zero.");
    const step = inst.linear ? inst.stepSize : 0;
    const qty = roundQty(usd / (price ?? now), step);
    if (!qty) return say(`The smallest size here is ${amount(step)} ${inst.base}.`);
    const had = getPaper().ledger.length;
    const wrong = placeOrder({ inst, side, type, qty, price, leverage: cfg.leverage });
    if (wrong) return say(wrong);
    const fill = getPaper().ledger.length > had ? getPaper().ledger.at(-1) : undefined;
    const did = fill?.kind === "fill" ? `${side > 0 ? "Bought" : "Sold"} ${amount(qty)} ${inst.base} at ${fmt(fill.price, inst.pricePrecision)}.` : `${side > 0 ? "Buy" : "Sell"} ${type} placed at ${fmt(price, inst.pricePrecision)}.`;
    say(did, false);
  };

  const now = menu && livePrice(inst.id);
  const tradeButton = "h-7 px-3 text-[12px] font-semibold phone:h-9 phone:px-4";
  return (
    <>
      <div ref={layer} className="pointer-events-none absolute left-0 top-0 z-10">
        {levels.map((l) => (
          <Line key={l.key} chart={chart} level={l} last={last} digits={inst.pricePrecision} labels={labels} arrange={arrange} priceAt={priceAt} say={say} />
        ))}
      </div>
      {/* On a phone the open panel has the order form, and the chart needs the space. */}
      {trades && !(phone && docked) && (
        <div ref={bar} className="absolute right-[68px] top-2 z-20 flex flex-col items-end gap-1 @max-2xl:top-11 phone:top-7">
          <div role="group" aria-label={`Paper trade ${inst.label}`} className="flex items-center overflow-hidden rounded-lg border border-line-strong bg-overlay/95">
            <button type="button" onClick={() => order(-1, "market")} title="Sell on paper at the last price" className={cx(tradeButton, "bg-down-soft text-down hover:brightness-125")}>Sell</button>
            <label className="flex items-center gap-0.5 px-2 text-[12px] text-faint" title={`Size of each order, at ${cfg.leverage}× leverage`}>
              $
              <input aria-label="Order size in dollars" inputMode="decimal" value={size} onChange={(e) => (setSize(e.target.value), setSaid(null))} className="num h-7 w-14 bg-transparent text-center text-text outline-none phone:h-9 phone:w-16" />
            </label>
            <button type="button" onClick={() => order(1, "market")} title="Buy on paper at the last price" className={cx(tradeButton, "bg-up-soft text-up hover:brightness-125")}>Buy</button>
            <button
              type="button"
              aria-pressed={docked}
              aria-label="Positions and orders"
              title={docked ? "Hide positions and orders" : "Show positions and orders"}
              onClick={() => (docked ? closeDock("bottom") : openPaper(inst.id, channel))}
              className="flex h-7 items-center border-l border-line px-2 text-muted hover:text-text phone:h-9 phone:px-3"
            >
              {docked ? <PanelBottomClose size={14} /> : <PanelBottomOpen size={14} />}
            </button>
          </div>
          <p role="status" aria-label="Paper order" className={said ? cx("num max-w-[280px] rounded-md bg-overlay/95 px-2 py-1 text-right text-[12px]", said.bad ? "text-amber" : "text-muted") : "sr-only"}>{said?.text}</p>
        </div>
      )}
      {menu && trades && (
          <Popover open onClose={() => setMenu(null)} anchor={menu} room={110} className="w-48">
            <MenuLabel>{typed(size) > 0 ? `${money(typed(size))} at ${cfg.leverage}×` : "Enter a size first"}</MenuLabel>
            {!now && <p className="px-2 pb-1.5 text-[12px] text-amber">{NO_PRICE}</p>}
            {!!now && waitingAt(menu.price, now).map(({ side, type }) => (
              <MenuItem key={type} onClick={() => (order(side, type, menu.price), setMenu(null))}>
                <span className={side > 0 ? "text-up" : "text-down"}>{side > 0 ? "Buy" : "Sell"} {type}</span>
                <span className="num ml-auto text-text">{fmt(menu.price, inst.pricePrecision)}</span>
              </MenuItem>
            ))}
          </Popover>
      )}
    </>
  );
}

// ---------------------------------------------------------------- lines

/** Suggested distance of a new stop and target, as in the order form. Drag them from there. */
const AWAY = { stop: 0.02, target: 0.04 };

function Line({ chart, level, last, digits, labels, arrange, priceAt, say }: {
  chart: Chart;
  level: PaperLevel;
  last: number | undefined;
  digits: number;
  labels: React.RefObject<Map<string, { el: HTMLElement; y: number | null }>>;
  arrange: () => void;
  priceAt: (y: number) => number;
  say: (text: string) => void;
}) {
  const { key, color, solid, kind, by } = level;
  const el = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const value = dragged ?? level.value;
  const id = `${GROUP}:${key}`;

  useEffect(() => {
    const label = { el: el.current!, y: null as number | null };
    const all = labels.current;
    all.set(key, label);
    chart.createOverlay({
      name: "paperLevel", id, groupId: GROUP, lock: true, points: [{ value: level.value }],
      extendData: { color, solid, text: fmt(level.value, digits), place: (y: number | null) => ((label.y = y), arrange()) },
    });
    return () => {
      all.delete(key);
      chart.removeOverlay({ id });
      arrange();
    };
    // Only a new line makes a new overlay. Its price and colour are updated below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, id]);
  useEffect(() => {
    const now = chart.getOverlays({ id })[0];
    if (now) chart.overrideOverlay({ id, points: [{ value }], extendData: { ...(now.extendData as object), color, solid, text: fmt(value, digits) } });
  }, [chart, id, value, color, solid, digits]);
  useEffect(arrange); // the text may have changed its width

  const p: Position | undefined = kind === "order" ? undefined : level.p;
  /** An algo looks after its own stop and target. */
  const movable = kind === "order" || ((kind === "stop" || kind === "target") && !by);

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!movable || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const box = e.currentTarget, top = chart.getDom(PANE, "main")!.getBoundingClientRect().top;
    // Keep the grip: the line must not jump to the pointer.
    const grip = e.clientY - (box.getBoundingClientRect().top + box.offsetHeight / 2);
    let to: number | null = null;
    box.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (to === null && Math.abs(ev.clientY - e.clientY) < 3) return;
      const next = priceAt(ev.clientY - top - grip);
      if (next > 0) setDragged((to = next));
    };
    const stop = (ev: PointerEvent) => {
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", stop);
      box.removeEventListener("pointercancel", stop);
      if (ev.type === "pointerup" && to !== null) say(kind === "order" ? moveOrder(level.o, to) : setLevel(kind as "stop" | "target", to));
      setDragged(null);
    };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", stop);
    box.addEventListener("pointercancel", stop);
  };
  const setLevel = (which: "stop" | "target", to: number | undefined): string => {
    const now = livePrice(p!.instrumentId);
    if (!now && to !== undefined) return NO_PRICE;
    return setLevels(p!, which === "stop" ? to : p!.sl, which === "target" ? to : p!.tp, now);
  };
  const add = (which: "stop" | "target") => {
    if (!last) return say(NO_PRICE);
    const to = last * (1 + p!.side * (which === "stop" ? -AWAY.stop : AWAY.target));
    say(setLevel(which, Number(to.toFixed(digits))));
  };

  const pnl = !p ? undefined : kind === "position" ? (last ? openPnl(p, last) : undefined) : kind === "liquidation" ? undefined : openPnl(p, value);
  const side = kind === "order" ? level.o.side : level.p.side;
  const [name, remove, title] =
    kind === "order" ? [`${side > 0 ? "Buy" : "Sell"} ${level.o.type} ${amount(level.o.qty)}`, () => cancelOrder(level.o.id), "Cancel this order"]
    : kind === "position" ? [`${side > 0 ? "Long" : "Short"} ${amount(level.p.qty)}`, () => say(closePosition(level.p)), "Close this position"]
    : kind === "stop" ? ["Stop loss", () => say(setLevel("stop", undefined)), "Remove the stop loss"]
    : kind === "target" ? ["Take profit", () => say(setLevel("target", undefined)), "Remove the take profit"]
    : ["Liquidation", undefined, ""];
  const small = "flex h-full items-center border-l border-line px-1.5 text-[11px] text-muted hover:bg-white/8 hover:text-text phone:px-2.5";

  return (
    <div
      ref={el}
      role="group"
      aria-label={by ? `${name}, ${by}` : name}
      onPointerDown={drag}
      title={movable ? "Drag to change the price" : undefined}
      style={{ borderColor: color, visibility: "hidden" }}
      className={cx(
        "num pointer-events-auto absolute left-0 top-0 flex h-[22px] touch-none select-none items-center overflow-hidden whitespace-nowrap rounded-md border bg-overlay text-[11px] phone:h-7",
        movable && (dragged === null ? "cursor-grab" : "z-10 cursor-grabbing"),
      )}
    >
      <span className="px-1.5">
        {by && <span className="text-faint">{by} · </span>}
        <span className={kind === "order" || kind === "position" ? (side > 0 ? "text-up" : "text-down") : undefined}>{name}</span>
        {dragged !== null && <span> {fmt(dragged, digits)}</span>}
        {pnl !== undefined && <span className={cx("ml-1.5", pnl > 0 ? "text-up" : pnl < 0 && "text-down")}>{money(pnl, true)}</span>}
      </span>
      {kind === "position" && !by && level.p.sl === undefined && <button type="button" className={small} title="Add a stop loss" aria-label="Add a stop loss" onClick={() => add("stop")}>SL</button>}
      {kind === "position" && !by && level.p.tp === undefined && <button type="button" className={small} title="Add a take profit" aria-label="Add a take profit" onClick={() => add("target")}>TP</button>}
      {remove && (kind === "order" || kind === "position" || !by) && (
        <button type="button" className={small} title={title} aria-label={title} onClick={remove}><X size={11} /></button>
      )}
    </div>
  );
}
