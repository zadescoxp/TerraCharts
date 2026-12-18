/** Canvas colours mirroring the tokens in app/globals.css (canvas can't read CSS vars cheaply). */
export const COLORS = {
  bg: "#05070c",
  surface: "#0b0e15",
  raised: "#131823",
  overlay: "#171d2a",
  text: "#e9edf5",
  muted: "#939cad",
  faint: "#69738a",
  line: "rgba(160,185,255,0.09)",
  terra: "#1a7cff",
  teal: "#2ad4c4",
  violet: "#9b7bff",
  amber: "#f5b83d",
  up: "#22c58b",
  down: "#f4475f",
} as const;

/** Swatches offered by the drawing / indicator style editors. */
export const SWATCHES = [
  "#1a7cff", "#f5b83d", "#22c58b", "#2ad4c4", "#4c8dff", "#9b7bff", "#f4475f", "#e9edf5", "#939cad",
];

export const FONT = "Host Grotesk, ui-sans-serif, system-ui";

export function withAlpha(hex: string, a: number) {
  if (hex.startsWith("rgba") || hex.startsWith("rgb")) return hex;
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
