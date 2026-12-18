"use client";

import { useState, useRef, useEffect } from "react";
import { ChevronDown, LayoutGrid, Plus, Search, Lock } from "lucide-react";
import { listPanels, type PanelCategory } from "@/core/panels";
import { openPanel, useWorkspace } from "@/core/workspace";
import { gate, useEntitlements } from "@/core/entitlements";
import { usePalette } from "./palette";
import { GRID_PRESETS, applyGridPreset, applyDefaultLayout } from "./layouts";
import { Logo } from "./Logo";

const CATEGORY_LABEL: Record<PanelCategory, string> = {
  charts: "Charts",
  futures: "Futures & perps",
  options: "Options",
  market: "Market",
  tools: "Tools",
};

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
        <div className="absolute left-0 top-9 z-50 min-w-64 rounded-xl border border-line bg-overlay/95 p-1.5 shadow-2xl backdrop-blur">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function Item({ onClick, children, locked }: { onClick: () => void; children: React.ReactNode; locked?: boolean }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-text hover:bg-white/6"
    >
      {children}
      {locked && <Lock size={12} className="ml-auto text-faint" />}
    </button>
  );
}

export function TopBar() {
  const show = usePalette((s) => s.show);
  const { signedIn, user, openPrompt } = useEntitlements();
  const panels = listPanels();
  const cats = [...new Set(panels.map((p) => p.category))];

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-bg px-3">
      <Logo />
      <div className="mx-2 h-5 w-px bg-line" />

      <Menu label="Window" icon={<Plus size={14} />}>
        {(close) =>
          cats.map((c) => (
            <div key={c} className="pb-1">
              <div className="px-2.5 pb-1 pt-2 text-[11px] uppercase tracking-wider text-faint">{CATEGORY_LABEL[c]}</div>
              {panels
                .filter((p) => p.category === c)
                .map((p) => (
                  <Item
                    key={p.id}
                    onClick={() => {
                      openPanel(p.id);
                      close();
                    }}
                  >
                    <p.icon size={15} className="text-muted" />
                    <span>{p.title}</span>
                  </Item>
                ))}
            </div>
          ))
        }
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
        className="mx-auto flex h-8 w-full max-w-md items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-faint hover:border-line-strong"
      >
        <Search size={14} />
        Search markets, panels, commands
        <kbd className="ml-auto rounded border border-line px-1.5 py-0.5 text-[11px] text-muted">
          {typeof navigator !== "undefined" && /Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>

      {signedIn ? (
        <div className="flex h-8 items-center gap-2 rounded-lg px-2 text-[13px] text-muted">
          <div className="flex size-6 items-center justify-center rounded-full bg-terra-soft text-[11px] font-semibold text-terra">
            {user?.name?.[0]?.toUpperCase() ?? "U"}
          </div>
          {user?.name}
        </div>
      ) : (
        <button
          onClick={() => openPrompt("manual")}
          className="h-8 rounded-lg bg-terra px-3.5 text-[13px] font-semibold text-black hover:brightness-110"
        >
          Sign in
        </button>
      )}
    </header>
  );
}
