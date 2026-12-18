"use client";

import { useMemo, useState } from "react";
import { Eye, EyeOff, Lock, Search, Settings2, X } from "lucide-react";
import { ANON_LIMITS, GATES_ENABLED, useEntitlements } from "@/core/entitlements";
import { INDICATORS, INDICATOR_BY_NAME, type IndicatorCategory } from "@/charting/catalog";
import type { IndicatorState } from "./types";
import { Modal, cx } from "./ui";

const CATS: (IndicatorCategory | "All")[] = ["All", "Trend", "Momentum", "Volatility", "Volume", "Crypto derivatives"];

/** Searchable indicator library with categories and the chart's active list. */
export function IndicatorDialog({
  open,
  onClose,
  active,
  onAdd,
  onRemove,
  onToggle,
  onEdit,
}: {
  open: boolean;
  onClose: () => void;
  active: IndicatorState[];
  onAdd: (name: string) => void;
  onRemove: (uid: string) => void;
  onToggle: (uid: string) => void;
  onEdit: (uid: string) => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<(typeof CATS)[number]>("All");
  const signedIn = useEntitlements((s) => s.signedIn);
  const counted = active.filter((i) => !INDICATOR_BY_NAME[i.name]?.free).length;
  const atLimit = GATES_ENABLED && !signedIn && counted >= ANON_LIMITS.indicatorsPerChart;

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return INDICATORS.filter(
      (d) =>
        (cat === "All" || d.category === cat) &&
        (!s || `${d.name} ${d.title} ${d.category} ${(d.keywords ?? []).join(" ")} ${d.description}`.toLowerCase().includes(s)),
    );
  }, [q, cat]);

  return (
    <Modal open={open} onClose={onClose} title="Indicators" width={720}>
      <div className="flex h-[520px] max-h-[70vh]">
        <div className="flex w-44 shrink-0 flex-col gap-0.5 border-r border-line p-2">
          {CATS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              className={cx(
                "h-8 rounded-md px-2.5 text-left text-[12px]",
                cat === c ? "bg-white/8 text-text" : "text-muted hover:bg-white/5 hover:text-text",
              )}
            >
              {c}
            </button>
          ))}
          {active.length > 0 && (
            <>
              <div className="mt-3 px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-faint">On this chart</div>
              <div className="flex flex-col gap-0.5 overflow-y-auto">
                {active.map((i) => (
                  <div key={i.uid} className="group flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-muted hover:bg-white/5">
                    <span className={cx("truncate", i.hidden && "opacity-50")}>{INDICATOR_BY_NAME[i.name]?.title ?? i.name}</span>
                    <span className="ml-auto hidden items-center gap-0.5 group-hover:flex">
                      <button title="Settings" onClick={() => onEdit(i.uid)} className="hover:text-text">
                        <Settings2 size={12} />
                      </button>
                      <button title={i.hidden ? "Show" : "Hide"} onClick={() => onToggle(i.uid)} className="hover:text-text">
                        {i.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                      </button>
                      <button title="Remove" onClick={() => onRemove(i.uid)} className="hover:text-down">
                        <X size={12} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
            <Search size={14} className="text-faint" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search indicators (RSI, funding, open interest…)"
              className="h-full flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
            />
          </div>
          {atLimit && (
            <div className="flex items-center gap-2 border-b border-line bg-terra-soft/50 px-3 py-2 text-[12px] text-muted">
              <Lock size={12} className="text-terra" />
              Without an account a chart holds {ANON_LIMITS.indicatorsPerChart} indicator (volume is free). Sign in to stack more.
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {list.map((d) => (
              <button
                key={d.name}
                type="button"
                onClick={() => onAdd(d.name)}
                className="group flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
              >
                <span className="mt-0.5 w-16 shrink-0 truncate text-[11px] font-semibold text-faint">{d.name}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[13px] text-text">
                    {d.title}
                    {d.derivs && <span className="rounded bg-teal/12 px-1.5 py-px text-[10px] font-medium text-teal">backfilled</span>}
                    {d.drawingTool && <span className="rounded bg-white/6 px-1.5 py-px text-[10px] text-muted">drawing tool</span>}
                    {d.free && <span className="rounded bg-up-soft px-1.5 py-px text-[10px] text-up">free</span>}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-muted">{d.description}</span>
                </span>
                <span className="mt-0.5 shrink-0 text-[11px] text-faint">{d.category}</span>
                {atLimit && !d.free && !d.drawingTool && <Lock size={12} className="mt-1 shrink-0 text-faint" />}
              </button>
            ))}
            {!list.length && <div className="p-8 text-center text-[12px] text-faint">No indicators match “{q}”.</div>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
