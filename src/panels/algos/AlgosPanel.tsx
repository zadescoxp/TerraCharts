"use client";

import { PanelRight, Settings2, SquareArrowOutUpRight, X } from "lucide-react";
import { closeDock, openDock } from "@/core/docks";
import type { PanelProps } from "@/core/panels";
import { usePhone } from "@/core/phone";
import { openSettings } from "@/core/settingsDialog";
import { openPanel, useWorkspace, type LinkChannel } from "@/core/workspace";
import { useInstrument } from "@/data/instruments";
import { PRESETS, type AlgoSetup } from "@/paper/algos";
import { getConfig, useAllAlgos, usePaper } from "@/paper/store";
import { StartCard } from "@/paper/ui";
import { ChannelDot, Toolbar } from "../common/PanelToolbar";
import { IconBtn, cx } from "../chart/ui";
import { Builder } from "./Builder";
import { AlgoList } from "./AlgoList";

export interface AlgosParams {
  channel?: LinkChannel;
  view?: "build" | "list";
  /** The setup being worked on. */
  draft?: AlgoSetup;
  /** Candles to test on. */
  candles?: number;
}

/** A first setup for a market, from the first preset. */
function fresh(instrumentId: string, label: string): AlgoSetup {
  const { title, setup } = PRESETS[0];
  return { ...setup, name: title, instrumentId, label, size: { unit: "percent", value: 0.25 }, leverage: getConfig().leverage };
}

export default function AlgosPanel({ panelId, params, updateParams, dock }: PanelProps<AlgosParams>) {
  const phone = usePhone();
  const channel = params.channel ?? "terra";
  const { account } = usePaper();
  const algos = useAllAlgos().filter((a) => !a.deleted);
  const linkedId = useWorkspace((s) => s.channels[channel]);
  const linked = useInstrument(linkedId);
  const view = params.view ?? (algos.length ? "list" : "build");
  const draft = params.draft ?? fresh(linkedId, linked?.label ?? linkedId.split(":").slice(2).join(":"));
  const running = algos.filter((a) => a.status === "running").length;

  return (
    <div className="@container flex h-full flex-col text-[12px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <div role="tablist" aria-label="Algos" className="flex items-center gap-0.5">
          {([["build", "Build"], ["list", `Your algos${algos.length ? ` ${algos.length}` : ""}`]] as const).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={view === id}
              onClick={() => updateParams({ view: id })}
              className={cx("num h-6 whitespace-nowrap rounded-md px-2 text-[12px] phone:h-9", view === id ? "bg-white/8 text-text" : "text-muted hover:text-text")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {running > 0 && <span className="num text-[11px] text-muted">{running} running</span>}
          <IconBtn title="Paper trading settings" onClick={() => openSettings("paper")}><Settings2 size={14} /></IconBtn>
          {dock && (
            <>
              <IconBtn title="Open as a window" onClick={() => (openPanel("algos", { ...params }, { window: true }), closeDock(dock))}><SquareArrowOutUpRight size={14} /></IconBtn>
              <IconBtn title="Hide algos" onClick={() => closeDock(dock)}><X size={15} /></IconBtn>
            </>
          )}
          {!dock && !phone && (
            <IconBtn title="Move to the side" onClick={() => (openDock("side", { ...params }), useWorkspace.getState().api?.getPanel(panelId)?.api.close())}><PanelRight size={14} /></IconBtn>
          )}
        </div>
      </Toolbar>
      <div className="min-h-0 flex-1">
        {!account ? (
          <StartCard text="Set up rules, test them on past prices, then let them trade." />
        ) : view === "build" ? (
          <Builder
            draft={draft}
            onChange={(d) => updateParams({ draft: d })}
            candles={params.candles ?? 3000}
            onCandles={(candles) => updateParams({ candles })}
            onStarted={() => updateParams({ view: "list" })}
          />
        ) : (
          <AlgoList
            onNew={() => updateParams({ view: "build" })}
            onCopy={({ name, instrumentId, label, resolution, direction, buy, sell, size, leverage, stop, target }) =>
              updateParams({ view: "build", draft: { name, instrumentId, label, resolution, direction, buy, sell, size, leverage, stop, target } })}
          />
        )}
      </div>
    </div>
  );
}
