import { WHY, type Entry } from "./logic";

const MINUS = "−";
const sign = (v: number, plus: boolean) => (v < 0 ? MINUS : plus && v > 0 ? "+" : "");

/** Money to the cent, or finer for very small amounts: "$1,204.50", "−$0.0042". */
export function money(v: number | undefined, plus = false): string {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a < 0.00005) return "$0.00";
  const digits = a < 0.1 ? 4 : 2;
  return `${sign(v, plus)}$${a.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
/** Whole dollars for a chart's axis, shortened when large. */
export const axisMoney = (v: number) =>
  Math.abs(v) >= 100_000 ? `${v < 0 ? MINUS : ""}$${Math.abs(v).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 })}` : money(Math.round(v)).replace(/\.00$/, "");
export function percent(v: number | undefined, digits = 2, plus = true): string {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const shown = Math.abs(v * 100).toFixed(digits);
  return `${Number(shown) ? sign(v, plus) : ""}${shown}%`;
}
export const amount = (v: number) => (Number.isFinite(v) ? v.toLocaleString("en-US", { maximumSignificantDigits: Math.abs(v) >= 1000 ? 7 : 5 }) : "–");
export const price = (v: number | undefined, precision?: number) => {
  if (v === undefined || !Number.isFinite(v)) return "–";
  const p = Math.min(precision ?? (v >= 1000 ? 1 : v >= 10 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 4 : 8), 10);
  return v.toLocaleString("en-US", { minimumFractionDigits: p, maximumFractionDigits: p });
};
/** What to type into a field for a number: no separators, no exponent, no float noise. */
export const plain = (v: number, digits = 8) => (Number.isFinite(v) ? String(Number(v.toFixed(digits))) : "");
/** A typed number. NaN when it is empty or not a number. */
export const typed = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(/,/g, "")));

export function entryText(e: Entry, precision?: number): string {
  if (e.kind === "funding") return `Funding ${money(e.amount, true)}`;
  if (e.kind === "levels") return "Stop and target changed";
  return `${WHY[e.why]}: ${e.side > 0 ? "bought" : "sold"} ${amount(e.qty)} at ${price(e.price, precision)}`;
}
