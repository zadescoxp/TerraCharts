/** Display formatters for options panels (tabular, compact). */

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** 1798185600000 → "25DEC26" */
export function fmtExpiry(ms: number) {
  const d = new Date(ms);
  return `${d.getUTCDate()}${MON[d.getUTCMonth()]}${String(d.getUTCFullYear()).slice(2)}`;
}

/** "25 Dec · 7d" */
export function fmtExpiryShort(ms: number, now = Date.now()) {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()].charAt(0)}${MON[d.getUTCMonth()].slice(1).toLowerCase()}`;
}

export function fmtDte(ms: number, now = Date.now()) {
  const h = (ms - now) / 3600_000;
  if (h < 24) return `${Math.max(0, Math.round(h))}h`;
  return `${Math.round(h / 24)}d`;
}

/** Price with precision adapted to magnitude. */
export function fmtPrice(v: number | undefined, digits?: number) {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const d = digits ?? (a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6);
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function fmtStrike(v: number) {
  if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return String(Number(v.toPrecision(6)));
}

/** Compact number: 1.2K, 3.4M, 5.6B. */
export function fmtCompact(v: number | undefined, digits = 1) {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const s = v < 0 ? "-" : "";
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(digits)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(digits)}M`;
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(digits)}K`;
  if (a >= 100) return `${s}${a.toFixed(0)}`;
  if (a >= 1) return `${s}${a.toFixed(Math.min(digits + 1, 2))}`;
  if (a === 0) return "0";
  return `${s}${a.toPrecision(2)}`;
}

export function fmtUsd(v: number | undefined, digits = 1) {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const c = fmtCompact(Math.abs(v), digits);
  return `${v < 0 ? "-" : ""}$${c}`;
}

/** Decimal vol → "55.3%" */
export function fmtIv(v: number | undefined, digits = 1) {
  if (v === undefined || !Number.isFinite(v) || v <= 0) return "–";
  return `${(v * 100).toFixed(digits)}%`;
}

/** Signed vol points: +1.2 */
export function fmtVolPts(v: number | undefined, digits = 2) {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const p = v * 100;
  return `${p > 0 ? "+" : ""}${p.toFixed(digits)}`;
}

export function fmtGreek(v: number | undefined, kind: "delta" | "gamma" | "vega" | "theta") {
  if (v === undefined || !Number.isFinite(v)) return "–";
  if (kind === "delta") return v.toFixed(2);
  if (kind === "gamma") {
    const a = Math.abs(v);
    if (a === 0) return "0";
    return a >= 0.01 ? v.toFixed(3) : v.toExponential(1);
  }
  return fmtPrice(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 2 : 3);
}

export function fmtTime(ms: number) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

export function fmtDate(ms: number, withTime = false) {
  const d = new Date(ms);
  const base = `${d.getDate()} ${MON[d.getMonth()].charAt(0)}${MON[d.getMonth()].slice(1).toLowerCase()}`;
  if (!withTime) return base;
  return `${base} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function fmtAgo(ms: number | undefined, now = Date.now()) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

export const VENUE_LABEL: Record<string, string> = {
  deribit: "Deribit",
  bybit: "Bybit",
  okx: "OKX",
  binance: "Binance",
};

/** Colours from the design tokens, for canvas code. */
export const C = {
  bg: "#08090b",
  surface: "#0e0f12",
  raised: "#14161a",
  line: "rgba(255,255,255,0.07)",
  lineStrong: "rgba(255,255,255,0.13)",
  text: "#e8e9ec",
  muted: "#8b8f98",
  faint: "#5a5e67",
  terra: "#1a7cff",
  teal: "#2ad4c4",
  violet: "#9b7bff",
  amber: "#f5b83d",
  up: "#22c58b",
  down: "#f4475f",
} as const;

/** Series palette for multi-line charts (expiries, venues). */
export const SERIES = [C.terra, C.teal, C.violet, C.amber, "#5aa9ff", "#e879b9", "#a3e635", "#f97316", "#94a3b8"];

export const VENUE_COLOR: Record<string, string> = {
  deribit: C.teal,
  bybit: C.amber,
  okx: C.violet,
  binance: "#5aa9ff",
};
