"use client";

import { useCallback, useEffect } from "react";
import { DockviewReact, type DockviewReadyEvent } from "dockview-react";
import "@/panels";
import { useWorkspace, openPanel } from "@/core/workspace";
import { registerCommand } from "@/core/commands";
import { listPanels } from "@/core/panels";
import { gate } from "@/core/entitlements";
import { loadInstruments } from "@/data/instruments";
import { PanelHost } from "./PanelHost";
import { TopBar } from "./TopBar";
import { StatusBar } from "./StatusBar";
import { CommandPalette } from "./CommandPalette";
import { SignInDialog } from "./SignInDialog";
import { usePalette } from "./palette";
import { applyDefaultLayout, applyGridPreset, GRID_PRESETS } from "./layouts";

const LAYOUT_KEY = "terra.layout.v1";
const components = { host: PanelHost };

export function Terminal() {
  const setApi = useWorkspace((s) => s.setApi);

  const onReady = useCallback(
    (e: DockviewReadyEvent) => {
      setApi(e.api);
      const saved = typeof window !== "undefined" ? localStorage.getItem(LAYOUT_KEY) : null;
      let restored = false;
      if (saved) {
        try {
          e.api.fromJSON(JSON.parse(saved));
          restored = e.api.panels.length > 0;
        } catch {
          restored = false;
        }
      }
      if (!restored) applyDefaultLayout(e.api);
      // Autosave the working layout locally (named/synced workspaces are gated).
      let t: ReturnType<typeof setTimeout>;
      e.api.onDidLayoutChange(() => {
        clearTimeout(t);
        t = setTimeout(() => localStorage.setItem(LAYOUT_KEY, JSON.stringify(e.api.toJSON())), 400);
      });
    },
    [setApi],
  );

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
      ...GRID_PRESETS.map((g) =>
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
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="relative min-h-0 flex-1">
        <DockviewReact
          className="dockview-theme-terra h-full"
          components={components}
          onReady={onReady}
          floatingGroupBounds="boundedWithinViewport"
        />
      </div>
      <StatusBar />
      <CommandPalette />
      <SignInDialog />
    </div>
  );
}
