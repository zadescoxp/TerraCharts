"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Copy, Lock, LockOpen, Trash2Icon } from "lucide-react";
import type { DrawingManager } from "@/charting/drawings";
import { DEFAULT_STYLE, TEXT_OVERLAYS, type Dash } from "@/charting/overlays";
import { SWATCHES } from "@/charting/palette";
import { TOOL_BY_OVERLAY } from "@/charting/tools";
import { IconBtn, Popover, Swatch, cx } from "./ui";

const WIDTHS = [1, 1.5, 2, 3, 4];
const DASHES: Dash[] = ["solid", "dashed", "dotted"];
const FILLS = [0, 0.08, 0.16, 0.3];
const FILLABLE = new Set([
  "rectangle", "circle", "ellipse", "triangle", "fibRetracement", "gannBox", "priceRange", "dateRange", "note",
  "parallelStraightLine", "priceChannelLine",
]);

function DashIcon({ d }: { d: Dash }) {
  return (
    <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden>
      <line x1="1" y1="3" x2="17" y2="3" stroke="currentColor" strokeWidth="1.6" strokeDasharray={d === "solid" ? undefined : d === "dashed" ? "4 3" : "1 2.5"} strokeLinecap="round" />
    </svg>
  );
}

/** Floating editor for the selected drawing: colour, width, dash, fill, text, lock, clone, delete. */
export function DrawingStyleBar({ dm }: { dm: DrawingManager }) {
  const st = useSyncExternalStore(dm.subscribe, dm.getState, dm.getState);
  if (!st.selectedId) return null;
  return <StyleBar key={st.selectedId} dm={dm} id={st.selectedId} editText={st.editTextId === st.selectedId} />;
}

function StyleBar({ dm, id, editText }: { dm: DrawingManager; id: string; editText: boolean }) {
  useSyncExternalStore(dm.subscribe, dm.getState, dm.getState); // re-render on style changes
  const [menu, setMenu] = useState<"color" | "width" | "dash" | "fill" | null>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const o = dm.getOverlay(id);
  const [text, setText] = useState(() => o?.extendData?.text ?? "");

  useEffect(() => {
    if (editText) setTimeout(() => textRef.current?.select(), 30);
  }, [editText]);

  if (!o || o.currentStep !== -1) return null;
  const style = { ...DEFAULT_STYLE, ...(o.extendData?.style ?? {}) };
  const isText = TEXT_OVERLAYS.has(o.name);
  const label = TOOL_BY_OVERLAY[o.name]?.label ?? o.name;

  return (
    <div
      className="absolute left-1/2 top-2 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-line-strong bg-overlay/95 px-1 py-0.5 shadow-[0_8px_28px_rgba(0,0,0,0.5)] backdrop-blur"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="px-1.5 text-[11px] text-faint">{label}</span>
      <div className="relative">
        <IconBtn title="Colour" onClick={() => setMenu(menu === "color" ? null : "color")}>
          <span className="size-3.5 rounded-full border border-white/20" style={{ background: style.color }} />
        </IconBtn>
        <Popover open={menu === "color"} onClose={() => setMenu(null)} className="left-0 top-8 grid w-[132px] grid-cols-5 gap-1.5 p-2">
          {SWATCHES.map((c) => (
            <Swatch key={c} color={c} active={c === style.color} onClick={() => dm.setStyle(o.id, { color: c })} />
          ))}
          <label className="col-span-5 mt-1 flex items-center gap-2 text-[11px] text-muted">
            Custom
            <input
              type="color"
              value={style.color.startsWith("#") ? style.color : "#4c8dff"}
              onChange={(e) => dm.setStyle(o.id, { color: e.target.value })}
              className="h-5 w-8 cursor-pointer rounded border-0 bg-transparent"
            />
          </label>
        </Popover>
      </div>
      <div className="relative">
        <IconBtn title="Line width" onClick={() => setMenu(menu === "width" ? null : "width")}>
          <span className="num text-[11px]">{style.width}px</span>
        </IconBtn>
        <Popover open={menu === "width"} onClose={() => setMenu(null)} className="left-0 top-8 w-24">
          {WIDTHS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => dm.setStyle(o.id, { width: w })}
              className={cx("flex h-7 w-full items-center gap-2 rounded-md px-2 text-[11px]", w === style.width ? "bg-white/8 text-text" : "text-muted hover:bg-white/5")}
            >
              <span className="w-8 rounded-full bg-current" style={{ height: w }} />
              {w}px
            </button>
          ))}
        </Popover>
      </div>
      <div className="relative">
        <IconBtn title="Line style" onClick={() => setMenu(menu === "dash" ? null : "dash")}>
          <DashIcon d={style.dash} />
        </IconBtn>
        <Popover open={menu === "dash"} onClose={() => setMenu(null)} className="left-0 top-8 w-28">
          {DASHES.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => dm.setStyle(o.id, { dash: d })}
              className={cx("flex h-7 w-full items-center gap-2 rounded-md px-2 text-[11px] capitalize", d === style.dash ? "bg-white/8 text-text" : "text-muted hover:bg-white/5")}
            >
              <DashIcon d={d} />
              {d}
            </button>
          ))}
        </Popover>
      </div>
      {FILLABLE.has(o.name) && (
        <div className="relative">
          <IconBtn title="Fill" onClick={() => setMenu(menu === "fill" ? null : "fill")}>
            <span className="size-3.5 rounded-[3px] border" style={{ borderColor: style.color, background: style.fill ? style.color : "transparent", opacity: style.fill ? 0.25 + style.fill * 2 : 1 }} />
          </IconBtn>
          <Popover open={menu === "fill"} onClose={() => setMenu(null)} className="left-0 top-8 w-28">
            {FILLS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => dm.setStyle(o.id, { fill: f })}
                className={cx("flex h-7 w-full items-center gap-2 rounded-md px-2 text-[11px]", f === style.fill ? "bg-white/8 text-text" : "text-muted hover:bg-white/5")}
              >
                {f === 0 ? "No fill" : `${Math.round(f * 100)}%`}
              </button>
            ))}
          </Popover>
        </div>
      )}
      {isText && (
        <input
          ref={textRef}
          value={text}
          placeholder="Text"
          onChange={(e) => {
            setText(e.target.value);
            dm.setText(o.id, e.target.value);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" || e.key === "Escape") {
              dm.doneEditingText();
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="mx-1 h-6 w-40 rounded-md border border-line-strong bg-surface px-2 text-[12px] outline-none focus:border-terra"
        />
      )}
      <div className="mx-0.5 h-4 w-px bg-line" />
      <IconBtn title={o.lock ? "Unlock" : "Lock"} active={o.lock} onClick={() => dm.toggleLockOne(o.id)}>
        {o.lock ? <Lock size={14} /> : <LockOpen size={14} />}
      </IconBtn>
      <IconBtn title="Clone" onClick={() => dm.clone(o.id)}>
        <Copy size={14} />
      </IconBtn>
      <IconBtn title="Delete (Del)" onClick={() => dm.removeSelected()}>
        <Trash2Icon size={14} />
      </IconBtn>
    </div>
  );
}
