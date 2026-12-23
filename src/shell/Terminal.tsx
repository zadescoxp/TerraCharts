"use client";

import { useCallback, useEffect } from "react";
import { DockviewReact, type DockviewReadyEvent } from "dockview-react";
import "@/panels";
import { useWorkspace, openPanel } from "@/core/workspace";
import { usePhone } from "@/core/phone";
import { registerCommand } from "@/core/commands";
import { listPanels } from "@/core/panels";
import { gate } from "@/core/entitlements";
import { loadInstruments } from "@/data/instruments";
import { applySnapshot, takeSnapshot } from "@/auth/workspaceSync";
import { Dock } from "./Dock";
import { PanelHost } from "./PanelHost";
import { TopBar } from "./TopBar";
import { StatusBar } from "./StatusBar";
import { CommandPalette } from "./CommandPalette";
import { SignInDialog } from "./SignInDialog";
import { SettingsDialog } from "./SettingsDialog";
import { Alerts } from "@/alerts/ui";
import { PaperTrading } from "@/paper/ui";
import { usePalette } from "./palette";
import { layoutKey } from "./layoutKey";
import { PhoneBar } from "./PhoneBar";
import { applyDefaultLayout, applyGridPreset, GRID_PRESETS } from "./layouts";

const components = { host: PanelHost };

export function Terminal() {
  const setApi = useWorkspace((s) => s.setApi);
  const phone = usePhone();

  const onReady = useCallback(
    (e: DockviewReadyEvent) => {
      setApi(e.api);
      const saved = typeof window !== "undefined" ? localStorage.getItem(layoutKey()) : null;
      let restored = false;
      if (saved) {
        try {
          const value = JSON.parse(saved);
          // Older releases stored the Dockview layout without its linked markets.
          applySnapshot(e.api, value.layout ? value : { layout: value, links: {} });
          restored = e.api.panels.length > 0;
        } catch {
          restored = false;
        }
      }
      if (!restored) applyDefaultLayout(e.api);
    },
    [setApi],
  );

  const api = useWorkspace((s) => s.api);
  useEffect(() => {
    if (!api) return;
    // Autosave the working layout locally (named/synced workspaces are gated).
    const key = layoutKey();
    let t: ReturnType<typeof setTimeout>;
    const save = () => {
      clearTimeout(t);
      try {
        localStorage.setItem(key, JSON.stringify(takeSnapshot(api)));
      } catch { /* storage disabled or full */ }
    };
    const schedule = () => {
      clearTimeout(t);
      t = setTimeout(save, 400);
    };
    const layout = api.onDidLayoutChange(schedule);
    const unsubscribe = useWorkspace.subscribe((s, prev) => {
      if (s.channels !== prev.channels || s.optionsUnderlying !== prev.optionsUnderlying) schedule();
    });
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(t);
      layout.dispose();
      unsubscribe();
      window.removeEventListener("pagehide", save);
    };
  }, [api]);

  // Global shortcuts.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const mod = ev.metaKey || ev.ctrlKey;
      if (mod && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        const p = usePalette.getState();
        if (p.open) p.hide();
        else p.show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Built-in commands: open any panel, grid presets, reset.
  useEffect(() => {
    const offs = listPanels().map((p) =>
      registerCommand({
        id: `panel.open.${p.id}`,
        group: "Panels",
        title: `Open ${p.title}`,
        icon: p.icon,
        keywords: [p.category, ...(p.keywords ?? [])],
        run: () => openPanel(p.id),
      }),
    );
    offs.push(
      ...(phone ? [] : GRID_PRESETS).map((g) =>
        registerCommand({
          id: `layout.grid.${g.id}`,
          group: "Layout",
          title: `Grid: ${g.title}`,
          icon: g.icon,
          run: () => {
            const api = useWorkspace.getState().api;
            if (api && gate("grid-layout")) applyGridPreset(api, g.id);
          },
        }),
      ),
      registerCommand({
        id: "layout.reset",
        group: "Layout",
        title: "Reset layout",
        run: () => {
          const api = useWorkspace.getState().api;
          if (api) applyDefaultLayout(api);
        },
      }),
    );
    loadInstruments().catch(() => {});
    return () => offs.forEach((o) => o());
  }, [phone]);

  return (
    <div className="flex h-full flex-col phone:h-dvh phone:pl-[env(safe-area-inset-left)] phone:pr-[env(safe-area-inset-right)]">
      <TopBar />
      <div className="flex min-h-0 flex-1 px-2 phone:px-0">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <DockviewReact
              // Phones and wider screens keep separate layouts, so crossing over starts afresh.
              key={phone ? "phone" : "wide"}
              className="dockview-theme-terra h-full"
              components={components}
              onReady={onReady}
              floatingGroupBounds="boundedWithinViewport"
            />
          </div>
          <Dock side="bottom" />
        </div>
        <Dock side="side" />
      </div>
      <StatusBar />
      {phone && <PhoneBar />}
      <CommandPalette />
      <SignInDialog />
      <SettingsDialog />
      <Alerts />
      <PaperTrading />
    </div>
  );
}
