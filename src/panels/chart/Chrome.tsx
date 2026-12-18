"use client";

import { useState } from "react";
import {
  ChartArea, ChartCandlestick, ChartColumn, ChartLine, ChevronDown, Star,
} from "lucide-react";
import type { Resolution } from "@/core/types";
import { SWATCHES } from "@/charting/palette";
import { ALL_RES } from "./types";
import { ZONES, zoneLabel } from "@/core/settings";
import { openSettings } from "@/core/settingsDialog";
import type { ChartSettings, ChartType } from "./theme";
import { Btn, MenuItem, MenuLabel, Modal, Popover, Swatch, cx } from "./ui";

const RES_GROUPS: { label: string; list: Resolution[] }[] = [
  { label: "Minutes", list: ["1m", "3m", "5m", "15m", "30m"] },
  { label: "Hours", list: ["1h", "2h", "4h", "6h", "12h"] },
  { label: "Days", list: ["1d", "1w"] },
];

const RES_NAME: Record<Resolution, string> = {
  "1m": "1 minute", "3m": "3 minutes", "5m": "5 minutes", "15m": "15 minutes", "30m": "30 minutes",
  "1h": "1 hour", "2h": "2 hours", "4h": "4 hours", "6h": "6 hours", "12h": "12 hours", "1d": "1 day", "1w": "1 week",
};

/** Favourite resolutions as quick buttons, plus a dropdown of all with star toggles. */
export function ResolutionPicker({
  value,
  favorites,
  onChange,
  onFavorites,
}: {
  value: Resolution;
  favorites: Resolution[];
  onChange: (r: Resolution) => void;
  onFavorites: (f: Resolution[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const favs = ALL_RES.filter((r) => favorites.includes(r));
  return (
    <div className="relative flex items-center">
      {favs.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={cx("num h-6 rounded-md px-1.5 text-[12px] phone:h-10 phone:px-2.5 phone:text-[13px]", r === value ? "bg-white/8 text-text" : "text-muted hover:text-text")}
        >
          {r}
        </button>
      ))}
      {!favs.includes(value) && <span className="num h-6 rounded-md bg-white/8 px-1.5 text-[12px] leading-6 text-text">{value}</span>}
      <button
        type="button"
        aria-label="All resolutions"
        onClick={() => setOpen((o) => !o)}
        className="flex h-6 w-5 items-center justify-center rounded-md text-faint hover:text-text phone:h-10 phone:w-8"
      >
        <ChevronDown size={13} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="left-0 top-8 w-48">
        {RES_GROUPS.map((g) => (
          <div key={g.label}>
            <MenuLabel>{g.label}</MenuLabel>
            {g.list.map((r) => {
              const fav = favorites.includes(r);
              return (
                <div key={r} className="flex items-center">
                  <MenuItem
                    active={r === value}
                    onClick={() => {
                      onChange(r);
                      setOpen(false);
                    }}
                  >
                    {RES_NAME[r]}
                  </MenuItem>
                  <button
                    type="button"
                    title={fav ? "Remove from favourites" : "Add to favourites"}
                    onClick={() => onFavorites(fav ? favorites.filter((x) => x !== r) : [...favorites, r])}
                    className={cx("flex size-7 shrink-0 items-center justify-center", fav ? "text-amber" : "text-faint hover:text-muted")}
                  >
                    <Star size={12} fill={fav ? "currentColor" : "none"} />
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </Popover>
    </div>
  );
}

function HeikinIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M7 3v4M7 17v4M17 6v3M17 15v3" />
      <rect x="4.5" y="7" width="5" height="10" rx="1" fill="currentColor" fillOpacity="0.35" />
      <rect x="14.5" y="9" width="5" height="6" rx="1" />
    </svg>
  );
}

function HollowIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M8 3v4M8 17v4M16 5v3M16 16v3" />
      <rect x="5" y="7" width="6" height="10" rx="1" />
      <rect x="13" y="8" width="6" height="8" rx="1" fill="currentColor" />
    </svg>
  );
}

export const CHART_TYPES: { id: ChartType; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: "candles", label: "Candles", icon: ChartCandlestick },
  { id: "hollow", label: "Hollow candles", icon: HollowIcon },
  { id: "heikin", label: "Heikin Ashi", icon: HeikinIcon },
  { id: "bars", label: "Bars (OHLC)", icon: ChartColumn },
  { id: "line", label: "Line", icon: ChartLine },
  { id: "area", label: "Area", icon: ChartArea },
];

export function ChartTypeMenu({ value, onChange }: { value: ChartType; onChange: (t: ChartType) => void }) {
  const [open, setOpen] = useState(false);
  const cur = CHART_TYPES.find((t) => t.id === value) ?? CHART_TYPES[0];
  return (
    <div className="relative">
      <button
        type="button"
        title={`Chart type: ${cur.label}`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 items-center gap-0.5 rounded-md px-1.5 text-muted hover:bg-white/6 hover:text-text"
      >
        <cur.icon size={15} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="left-0 top-8 w-44">
        {CHART_TYPES.map((t) => (
          <MenuItem
            key={t.id}
            active={t.id === value}
            onClick={() => {
              onChange(t.id);
              setOpen(false);
            }}
          >
            <t.icon size={14} />
            {t.label}
          </MenuItem>
        ))}
      </Popover>
    </div>
  );
}

export function ChartSettingsDialog({
  open,
  onClose,
  value,
  onChange,
  onReset,
}: {
  open: boolean;
  onClose: () => void;
  value: ChartSettings;
  onChange: (s: Partial<ChartSettings>) => void;
  /** Drop this chart's own settings and follow the app-wide ones. */
  onReset: () => void;
}) {
  const row = "flex items-center justify-between gap-3 text-[12px] text-muted";
  const toggle = (k: "grid" | "lastPriceLine" | "highLowMarks") => (
    <button
      type="button"
      role="switch"
      aria-checked={value[k]}
      onClick={() => onChange({ [k]: !value[k] })}
      className={cx("relative h-5 w-9 rounded-full transition-colors", value[k] ? "bg-terra" : "bg-white/12")}
    >
      <span className={cx("absolute top-0.5 size-4 rounded-full bg-white transition-all", value[k] ? "left-[18px]" : "left-0.5")} />
    </button>
  );
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings for this chart"
      width={420}
      footer={
        <>
          <Btn onClick={onReset}>Reset</Btn>
          <Btn onClick={() => (onClose(), openSettings("chart"))}>Change for all charts</Btn>
          <div className="flex-1" />
          <Btn primary onClick={onClose}>
            Done
          </Btn>
        </>
      }
    >
      <div className="space-y-5 p-4">
        <section className="space-y-2.5">
          <div className="text-[11px] font-medium text-faint">Candles</div>
          {(["upColor", "downColor"] as const).map((k) => (
            <div key={k} className={row}>
              {k === "upColor" ? "Up colour" : "Down colour"}
              <div className="flex items-center gap-1.5">
                {SWATCHES.slice(0, 7).map((c) => (
                  <Swatch key={c} color={c} active={value[k] === c} onClick={() => onChange({ [k]: c })} />
                ))}
                <input
                  type="color"
                  value={value[k]}
                  onChange={(e) => onChange({ [k]: e.target.value })}
                  className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
                />
              </div>
            </div>
          ))}
          <div className={row}>
            Colour candles by
            <select
              value={value.compareRule}
              onChange={(e) => onChange({ compareRule: e.target.value as ChartSettings["compareRule"] })}
              className="h-8 rounded-md border border-line-strong bg-surface px-2 text-[12px] outline-none"
            >
              <option value="current_open">Close vs open</option>
              <option value="previous_close">Close vs previous close</option>
            </select>
          </div>
        </section>
        <section className="space-y-2.5">
          <div className="text-[11px] font-medium text-faint">Canvas</div>
          <div className={row}>Grid lines {toggle("grid")}</div>
          <div className={row}>Last price line {toggle("lastPriceLine")}</div>
          <div className={row}>High / low marks {toggle("highLowMarks")}</div>
          <div className={row}>
            Timezone
            <select
              value={value.timezone}
              onChange={(e) => onChange({ timezone: e.target.value })}
              className="h-8 rounded-md border border-line-strong bg-surface px-2 text-[12px] outline-none"
            >
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  {zoneLabel(z)}
                </option>
              ))}
            </select>
          </div>
        </section>
      </div>
    </Modal>
  );
}
