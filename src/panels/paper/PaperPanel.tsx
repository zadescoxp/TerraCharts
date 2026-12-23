"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, ChevronDown, Settings2 } from "lucide-react";
import { closeDock } from "@/core/docks";
import type { PanelProps } from "@/core/panels";
import { openSettings } from "@/core/settingsDialog";
import { openPanel, useWorkspace, type LinkChannel } from "@/core/workspace";
import { useInstrument } from "@/data/instruments";
import { useTicker } from "@/data/live/tickers";
import { Stat, StatRow } from "@/options/ui/chrome";
import { freeCash, usedMargin } from "@/paper/logic";
import { money, percent } from "@/paper/text";
import { StartCard, useAccount, usePrices } from "@/paper/ui";
import { ChannelDot, InstrumentButton, Toolbar } from "../common/PanelToolbar";
import { Divider, IconBtn, cx } from "../chart/ui";
import { dirClass, fmtPct, fmtPrice } from "../market-watch/shared";
import { History, Orders, Positions, Results } from "./Lists";
import { Ticket, type TicketParams } from "./Ticket";

type Tab = "order" | "positions" | "orders" | "history" | "results";
export interface PaperParams extends TicketParams {
  channel?: LinkChannel;
  tab?: Tab;
}

/** Below this width the order form is a tab of its own. */
const WIDE = 660;
const tone = (v: number | undefined) => (!v || Math.abs(v) < 0.005 ? undefined : v > 0 ? "up" : "down");

export default function PaperPanel({ params, updateParams, dock }: PanelProps<PaperParams>) {
  const channel = params.channel ?? "terra";
  const instrumentId = useWorkspace((s) => s.channels[channel]);
  const inst = useInstrument(instrumentId);
  const ticker = useTicker(instrumentId);
  usePrices([instrumentId]);
  const { paper, state, positions, prices, open, value } = useAccount();

  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    // Behind another tab the width is 0. Ignore it, or a half-typed order would be lost.
    const ro = new ResizeObserver(([e]) => e.contentRect.width && setWide(e.contentRect.width >= WIDE));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const waiting = paper.orders.filter((o) => o.status === "open");
  const tab = params.tab === "order" || !params.tab ? (wide ? "positions" : "order") : params.tab;
  const tabs: [Tab, string][] = [
    ...(wide ? [] : [["order", "Order"] as [Tab, string]]),
    ["positions", `Positions${positions.length ? ` ${positions.length}` : ""}`],
    ["orders", `Orders${waiting.length ? ` ${waiting.length}` : ""}`],
    ["history", "History"],
    ["results", "Results"],
  ];
  const ticket = <Ticket key={instrumentId} inst={inst} last={ticker?.last} params={params} updateParams={updateParams} />;
  const start = paper.account?.start ?? 0;
  const stats: { label: string; value: string; tone?: "up" | "down"; title?: string }[] = [
    { label: "Account value", value: money(value), title: "Balance plus open profit and loss" },
    { label: "Open P&L", value: money(open, true), tone: tone(open) },
    { label: "Free balance", value: money(freeCash(state)), title: "What new trades can still use" },
    { label: "Since start", value: value === undefined ? "–" : percent(value / start - 1), tone: tone(value === undefined ? undefined : value - start), title: `Started with ${money(start)}` },
    { label: "Margin in use", value: money(usedMargin(state)) },
  ];

  return (
    <div ref={box} className="@container flex h-full flex-col text-[12px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        {/* On a phone, picking a market here must not jump to the chart. */}
        <InstrumentButton
          channel={channel}
          inst={inst}
          kinds={["perp", "future"]}
          onPick={(i) => useWorkspace.setState((s) => ({ channels: { ...s.channels, [channel]: i.id } }))}
        />
        <span className="num text-[13px]">{fmtPrice(ticker?.last, inst?.pricePrecision)}</span>
        <span className={cx("num text-[11px]", dirClass(ticker?.change24h))}>{ticker?.change24h === undefined ? "" : fmtPct(ticker.change24h)}</span>
        {/* In the dock every line of height counts, so the figures share the top one. */}
        {dock && paper.account && (
          <>
            <Divider />
            <div className="flex min-w-0 items-center gap-4 overflow-x-auto px-1 text-[12px] [scrollbar-width:none]">
              {stats.map((s) => (
                <span key={s.label} title={s.title} className="flex shrink-0 gap-1.5 whitespace-nowrap">
                  <span className="text-faint">{s.label}</span>
                  <span className={cx("num font-medium", s.tone === "up" && "text-up", s.tone === "down" && "text-down")}>{s.value}</span>
                </span>
              ))}
            </div>
          </>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          <IconBtn title="Algos" onClick={() => openPanel("algos", { channel })}><Bot size={14} /></IconBtn>
          <IconBtn title="Paper trading settings" onClick={() => openSettings("paper")}><Settings2 size={14} /></IconBtn>
          {dock && <IconBtn title="Hide paper trading" onClick={() => closeDock(dock)}><ChevronDown size={16} /></IconBtn>}
        </div>
      </Toolbar>
      {!paper.account ? (
        <div className="min-h-0 flex-1"><StartCard text="Buy, sell and test algos, with the fees and slippage you set." /></div>
      ) : (
        <>
          {!dock && <StatRow>{stats.map((s) => <Stat key={s.label} {...s} />)}</StatRow>}
          <div className="flex min-h-0 flex-1">
            {wide && <div className={cx("w-[256px] shrink-0 overflow-y-auto border-r border-line", dock && "@4xl:w-[480px]")}>{ticket}</div>}
            <div className="flex min-w-0 flex-1 flex-col">
              <div role="tablist" aria-label="Paper trading" className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 [scrollbar-width:none] phone:h-11">
                {tabs.map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => updateParams({ tab: id })}
                    className={cx("num h-6 whitespace-nowrap rounded-md px-2 text-[12px] phone:h-9", tab === id ? "bg-white/8 text-text" : "text-muted hover:text-text")}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div role="tabpanel" className="@container min-h-0 flex-1 overflow-auto">
                {tab === "order" && ticket}
                {tab === "positions" && <Positions positions={positions} prices={prices} />}
                {tab === "orders" && <Orders orders={paper.orders} />}
                {tab === "history" && <History paper={paper} />}
                {tab === "results" && <Results paper={paper} state={state} />}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
