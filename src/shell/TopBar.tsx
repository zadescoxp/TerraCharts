"use client";

import { useState, useRef, useEffect } from "react";
import { ChevronDown, LayoutGrid, Plus, Search, Settings } from "lucide-react";
import { usePhone } from "@/core/phone";
import { useWorkspace } from "@/core/workspace";
import { GATES_ENABLED, gate, useEntitlements } from "@/core/entitlements";
import { usePalette } from "./palette";
import { GRID_PRESETS, applyGridPreset, applyDefaultLayout } from "./layouts";
import { Logo, LogoMark } from "./Logo";
import { Item, WindowList } from "./WindowList";
import { AccountMenu } from "./AccountMenu";
import { AlertsMenu } from "@/alerts/ui";
import { openSettings } from "@/core/settingsDialog";

function Menu({
  label,
  icon,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-muted hover:bg-white/5 hover:text-text"
      >
        {icon}
        {label}
        <ChevronDown size={13} className="opacity-60" />
      </button>
      {open && (
        <div className="absolute left-0 top-9 z-50 max-h-[calc(100dvh-4rem)] overflow-y-auto min-w-64 sheet p-1.5">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const show = usePalette((s) => s.show);
  const signedIn = useEntitlements((s) => s.signedIn) || !GATES_ENABLED;
  const phone = usePhone();

  const settings = (
    <button
      onClick={() => openSettings("chart")}
      aria-label="Settings"
      title="Settings"
      className="mr-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white/5 hover:text-text phone:mr-0 phone:size-10"
    >
      <Settings size={16} className="phone:size-5" />
    </button>
  );

  if (phone)
    return (
      <header className="flex h-13 shrink-0 items-center gap-0.5 pl-2 pr-2.5">
        <LogoMark size={34} className="shrink-0" />
        <button onClick={show} className="ml-2 mr-auto flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl bg-raised px-3 text-[14px] text-muted">
          <Search size={16} className="shrink-0" />
          <span className="truncate">Search markets</span>
        </button>
        <AlertsMenu />
        {settings}
        <AccountMenu />
      </header>
    );

  return (
    <header className="flex h-12 shrink-0 items-center gap-1 px-3">
      <Logo />
      <div className="w-3" />

      <Menu label="Window" icon={<Plus size={14} />}>
        {(close) => (
          <div className="w-[min(640px,calc(100vw-2rem))] gap-x-2 sm:columns-2">
            <WindowList onPick={close} />
          </div>
        )}
      </Menu>

      <Menu label="Layout" icon={<LayoutGrid size={14} />}>
        {(close) => (
          <>
            {GRID_PRESETS.map((g) => (
              <Item
                key={g.id}
                locked={!signedIn}
                onClick={() => {
                  close();
                  const api = useWorkspace.getState().api;
                  if (api && gate("grid-layout")) applyGridPreset(api, g.id);
                }}
              >
                <g.icon size={15} className="text-muted" />
                {g.title}
              </Item>
            ))}
            <div className="my-1 h-px bg-line" />
            <Item
              onClick={() => {
                close();
                const api = useWorkspace.getState().api;
                if (api) applyDefaultLayout(api);
              }}
            >
              Reset to default
            </Item>
          </>
        )}
      </Menu>

      <button
        onClick={show}
        className="mx-auto flex h-8 w-full max-w-md items-center gap-2 rounded-lg bg-raised px-3 text-[13px] text-muted hover:bg-overlay"
      >
        <Search size={14} />
        Search markets, panels, commands
        <kbd className="ml-auto rounded bg-white/6 px-1.5 py-0.5 text-[11px] text-muted">
          {typeof navigator !== "undefined" && /Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>

      <AlertsMenu />
      {settings}
      <AccountMenu />
    </header>
  );
}
