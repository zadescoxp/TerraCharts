/** Canvas colours mirroring the tokens in app/globals.css (canvas can't read CSS vars cheaply). */
export const COLORS = {
  bg: "#08090b",
  surface: "#0e0f12",
  raised: "#14161a",
  overlay: "#1a1c21",
  text: "#e8e9ec",
  muted: "#8b8f98",
  faint: "#5a5e67",
  line: "rgba(255,255,255,0.07)",
  terra: "#1a7cff",
  teal: "#2ad4c4",
  violet: "#9b7bff",
  amber: "#f5b83d",
  up: "#22c58b",
  down: "#f4475f",
} as const;

/** Swatches offered by the drawing / indicator style editors. */
export const SWATCHES = [
  "#1a7cff", "#f5b83d", "#22c58b", "#2ad4c4", "#4c8dff", "#9b7bff", "#f4475f", "#e8e9ec", "#8b8f98",
];

export const FONT = "Host Grotesk, ui-sans-serif, system-ui";

export function withAlpha(hex: string, a: number) {
  if (hex.startsWith("rgba") || hex.startsWith("rgb")) return hex;
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
