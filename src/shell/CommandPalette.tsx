"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { Command } from "cmdk";
import { listCommands, subscribeCommands } from "@/core/commands";
import { useWorkspace, openPanel } from "@/core/workspace";
import { searchInstruments } from "@/data/instruments";
import type { Instrument } from "@/core/types";
import { AssetLogo, VenueLogo } from "@/data/logos";
import { usePalette } from "./palette";
import { LogoLoader } from "@/shell/LogoLoader";

export function CommandPalette() {
  const open = usePalette((s) => s.open);
  return open ? <PaletteContent /> : null;
}

function PaletteContent() {
  const { mode, onPick, kinds, hide } = usePalette();
  const [q, setQ] = useState("");
  const instruments = useWorkspace((s) => s.instruments);
  const commands = useSyncExternalStore(subscribeCommands, listCommands, listCommands);

  const all = useMemo(() => Object.values(instruments), [instruments]);
  const hits = useMemo(() => {
    const pool = kinds ? all.filter((i) => kinds.includes(i.kind)) : all;
    return searchInstruments(pool, q, mode === "instrument" ? 60 : 12);
  }, [all, q, kinds, mode]);

  const pick = (i: Instrument) => {
    if (onPick) onPick(i);
    else {
      useWorkspace.getState().setChannelInstrument("terra", i.id);
      if (!useWorkspace.getState().api?.panels.some((p) => p.params?.panelType === "chart")) openPanel("chart");
    }
    hide();
  };

  const groups = mode === "all" ? [...new Set(commands.map((c) => c.group))] : [];

  return (
    <div className="fixed inset-0 z-[110] flex items-start justify-center bg-black/50 pt-[12vh] phone:pt-3 backdrop-blur-[2px]" onMouseDown={hide}>
      <Command
        label="Command palette"
        shouldFilter={false}
        className="w-[640px] max-w-[92vw] overflow-hidden sheet"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          hide();
        }}
      >
        <Command.Input
          autoFocus
          value={q}
          onValueChange={setQ}
          placeholder={mode === "instrument" ? "Search futures, perps, US stock perps…" : "Search markets, panels, commands…"}
          className="h-13 w-full border-b border-line bg-transparent px-4 text-[15px] outline-none placeholder:text-faint"
        />
        <Command.List className="max-h-[420px] overflow-y-auto py-2 phone:max-h-[calc(100dvh-6rem)] phone:overscroll-contain">
          <Command.Empty className="px-4 py-6 text-center text-sm text-faint">
            {all.length ? "No results" : <LogoLoader size={36} label="Loading markets" />}
          </Command.Empty>

          {hits.length > 0 && (
            <Command.Group heading="Markets">
              {hits.map((i) => (
                <Command.Item key={i.id} value={i.id} onSelect={() => pick(i)}>
                  <AssetLogo inst={i} size={18} />
                  <span className="font-medium">{i.kind === "future" ? i.label : i.base}</span>
                  {i.name && <span className="max-w-[140px] truncate text-muted">{i.name}</span>}
                  <span className="text-faint">{i.kind === "perp" ? "Perp" : i.kind === "future" ? "Future" : i.kind}</span>
                  {i.assetClass === "commodity" && (
                    <span className="rounded bg-amber/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber">CMDTY</span>
                  )}
                  {i.assetClass === "us-stock" && (
                    <span className="rounded bg-violet/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet">US STOCK</span>
                  )}
                  <span className="num text-faint phone:hidden">{i.venueSymbol}</span>
                  <span className="ml-auto flex items-center gap-1.5 text-[12px] capitalize text-muted">
                    <VenueLogo venue={i.venue} size={13} />
                    {i.dex ? `${i.venue} · ${i.dex}` : i.venue}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}

          {groups.map((g) => {
            const s = q.trim().toLowerCase();
            const items = commands.filter(
              (c) => c.group === g && (!s || `${c.title} ${(c.keywords ?? []).join(" ")}`.toLowerCase().includes(s)),
            );
            if (!items.length) return null;
            return (
              <Command.Group key={g} heading={g}>
                {items.slice(0, s ? 20 : 6).map((c) => (
                  <Command.Item
                    key={c.id}
                    value={c.id}
                    onSelect={() => {
                      hide();
                      c.run();
                    }}
                  >
                    {c.icon ? <c.icon size={15} className="text-muted" /> : <span className="w-[15px]" />}
                    {c.title}
                    {c.shortcut && <kbd className="ml-auto text-[11px] text-faint">{c.shortcut}</kbd>}
                  </Command.Item>
                ))}
              </Command.Group>
            );
          })}
        </Command.List>
      </Command>
    </div>
  );
}
