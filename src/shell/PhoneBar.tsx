"use client";

import { useEffect, useReducer, useState } from "react";
import { LayoutGrid, X } from "lucide-react";
import type { IDockviewPanel } from "dockview-react";
import { getPanel } from "@/core/panels";
import { useWorkspace } from "@/core/workspace";
import { applyDefaultLayout } from "./layouts";
import { Item, WindowList } from "./WindowList";

const SHORT: Record<string, string> = { chart: "Chart", "market-watch": "Markets", "options-chain": "Options", paper: "Paper" };
const SLOTS = 4;

const typeOf = (p: IDockviewPanel) => String(p.params?.panelType);

/** Switches between the open windows on a phone, and opens more. */
export function PhoneBar() {
  const api = useWorkspace((s) => s.api);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!api) return;
    const subs = [api.onDidActivePanelChange(refresh), api.onDidAddPanel(refresh), api.onDidRemovePanel(refresh), api.onDidLayoutFromJSON(refresh)];
    refresh();
    return () => subs.forEach((s) => s.dispose());
  }, [api]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  const panels = api?.panels ?? [];
  const active = api?.activePanel;
  const at = active ? panels.indexOf(active) : 0;
  // The window on screen always has a place in the bar.
  const shown = at < SLOTS ? panels.slice(0, SLOTS) : [...panels.slice(0, SLOTS - 1), panels[at]];
  const tab = "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium";

  return (
    <>
      <nav aria-label="Windows" className="flex h-[calc(56px+env(safe-area-inset-bottom))] shrink-0 border-t border-line bg-surface px-1 pb-[env(safe-area-inset-bottom)]">
        {shown.map((p) => {
          const def = getPanel(typeOf(p));
          const Icon = def?.icon ?? LayoutGrid;
          const on = p === active && !open;
          return (
            <button key={p.id} aria-current={on ? "page" : undefined} onClick={() => (p.api.setActive(), setOpen(false))} className={`${tab} ${on ? "text-terra" : "text-muted"}`}>
              <Icon size={20} />
              <span className="max-w-full truncate px-1">{SHORT[typeOf(p)] ?? def?.title ?? p.title}</span>
            </button>
          );
        })}
        <button aria-expanded={open} onClick={() => setOpen(!open)} className={`${tab} ${open ? "text-terra" : "text-muted"}`}>
          <LayoutGrid size={20} />
          More
        </button>
      </nav>
      {open && api && (
        <div role="dialog" aria-label="Windows" className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] top-0 z-[80] flex flex-col justify-end bg-black/55" onClick={() => setOpen(false)}>
          <div className="max-h-[82%] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-line-strong bg-overlay p-2" onClick={(e) => e.stopPropagation()}>
            <div className="px-2.5 pb-1 pt-2 text-[12px] text-faint">Open now</div>
            {panels.map((p) => (
              <div key={p.id} className="flex items-center">
                <Item onClick={() => (p.api.setActive(), setOpen(false))}>
                  <span className={`truncate font-medium ${p === active ? "text-terra" : ""}`}>{p.title}</span>
                </Item>
                {panels.length > 1 && (
                  <button aria-label={`Close ${p.title}`} onClick={() => p.api.close()} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted">
                    <X size={16} />
                  </button>
                )}
              </div>
            ))}
            <div className="my-1 h-px bg-line" />
            <WindowList onPick={() => setOpen(false)} />
            <div className="my-1 h-px bg-line" />
            <Item onClick={() => (applyDefaultLayout(api), setOpen(false))}>Reset to default</Item>
          </div>
        </div>
      )}
    </>
  );
}
