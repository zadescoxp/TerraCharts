"use client";

import { Lock } from "lucide-react";
import { listPanels, type PanelCategory } from "@/core/panels";
import { openPanel } from "@/core/workspace";
import { GATES_ENABLED, GUEST_PANELS, useEntitlements } from "@/core/entitlements";

const CATEGORY_LABEL: Record<PanelCategory, string> = {
  charts: "Charts",
  futures: "Futures & perps",
  options: "Options",
  market: "Market",
  paper: "Practice",
  tools: "Tools",
};

export function Item({ onClick, children, locked, label }: { onClick: () => void; children: React.ReactNode; locked?: boolean; label?: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="flex w-full break-inside-avoid items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-text hover:bg-white/6"
    >
      {children}
      {locked && <Lock size={12} className="ml-auto shrink-0 text-faint" />}
    </button>
  );
}

/** Every window that can be opened, by category. */
export function WindowList({ onPick }: { onPick: () => void }) {
  const signedIn = useEntitlements((s) => s.signedIn) || !GATES_ENABLED;
  const panels = listPanels();
  return [...new Set(panels.map((p) => p.category))].map((c) => (
    <div key={c} className="pb-2">
      <div className="break-after-avoid px-2.5 pb-1 pt-2 text-[12px] text-faint">{CATEGORY_LABEL[c]}</div>
      {panels
        .filter((p) => p.category === c)
        .map((p) => (
          <Item
            key={p.id}
            label={p.title}
            locked={!signedIn && !GUEST_PANELS.includes(p.id)}
            onClick={() => {
              openPanel(p.id);
              onPick();
            }}
          >
            <p.icon size={16} className="shrink-0 text-terra" />
            <span className="min-w-0">
              <span className="block font-medium">{p.title}</span>
              {p.description && <span className="line-clamp-2 text-[12px] leading-snug text-muted">{p.description}</span>}
            </span>
          </Item>
        ))}
    </div>
  ));
}
