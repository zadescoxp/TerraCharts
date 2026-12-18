import type { LucideIcon } from "lucide-react";
import {
  Anchor, ArrowRightToLine, ArrowUp, ArrowUpRight, Circle, Columns3, Egg, Fan, Grid3x3,
  MessageSquareText, Minus, MoveDiagonal2, MoveHorizontal, MoveUpRight, MoveVertical, Pencil, Rows2, Rows4,
  Ruler, SeparatorVertical, Slash, Spline, Square, Tag, TrendingDown, TrendingUp, Triangle, Type,
  Waypoints, SquareDashed,
} from "lucide-react";

/**
 * Drawing tools shown in the chart's left toolbar. `overlay` is the KLineChart
 * overlay name (built-in or registered in overlays.ts).
 */
export interface ToolDef {
  id: string;
  overlay: string;
  label: string;
  icon: LucideIcon;
  /** Single letter that starts the tool. Alt with the letter always works too. */
  key?: string;
}

export interface ToolGroup {
  id: string;
  label: string;
  tools: ToolDef[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "lines",
    label: "Lines",
    tools: [
      { id: "trend", overlay: "segment", label: "Trend line", icon: Slash, key: "T" },
      { id: "ray", overlay: "rayLine", label: "Ray", icon: MoveUpRight },
      { id: "extended", overlay: "straightLine", label: "Extended line", icon: MoveDiagonal2 },
      { id: "arrow", overlay: "arrow", label: "Arrow", icon: ArrowUpRight },
      { id: "hline", overlay: "horizontalStraightLine", label: "Horizontal line", icon: Minus, key: "H" },
      { id: "hray", overlay: "horizontalRayLine", label: "Horizontal ray", icon: ArrowRightToLine },
      { id: "vline", overlay: "verticalStraightLine", label: "Vertical line", icon: SeparatorVertical, key: "V" },
      { id: "vray", overlay: "verticalRayLine", label: "Vertical ray", icon: ArrowUp },
      { id: "priceLine", overlay: "priceLine", label: "Price line", icon: Tag },
    ],
  },
  {
    id: "freehand",
    label: "Freehand",
    tools: [{ id: "brush", overlay: "brush", label: "Pencil", icon: Pencil, key: "P" }],
  },
  {
    id: "channels",
    label: "Channels",
    tools: [
      { id: "parallel", overlay: "parallelStraightLine", label: "Parallel channel", icon: Rows2, key: "C" },
      { id: "priceChannel", overlay: "priceChannelLine", label: "Price channel", icon: Waypoints },
    ],
  },
  {
    id: "fib",
    label: "Fibonacci & Gann",
    tools: [
      { id: "fibRet", overlay: "fibRetracement", label: "Fib retracement", icon: Rows4, key: "F" },
      { id: "fibExt", overlay: "fibExtension", label: "Trend-based fib extension", icon: Spline },
      { id: "fibFan", overlay: "fibFan", label: "Fib fan", icon: Fan },
      { id: "fibTime", overlay: "fibTimeZones", label: "Fib time zones", icon: Columns3 },
      { id: "gann", overlay: "gannBox", label: "Gann box", icon: Grid3x3 },
    ],
  },
  {
    id: "shapes",
    label: "Shapes",
    tools: [
      { id: "rect", overlay: "rectangle", label: "Rectangle", icon: Square, key: "R" },
      { id: "circle", overlay: "circle", label: "Circle", icon: Circle },
      { id: "ellipse", overlay: "ellipse", label: "Ellipse", icon: Egg },
      { id: "triangle", overlay: "triangle", label: "Triangle", icon: Triangle },
      { id: "curve", overlay: "curve", label: "Arc / curve", icon: Spline },
    ],
  },
  {
    id: "positions",
    label: "Positions & measure",
    tools: [
      { id: "long", overlay: "longPosition", label: "Long position", icon: TrendingUp, key: "L" },
      { id: "short", overlay: "shortPosition", label: "Short position", icon: TrendingDown, key: "S" },
      { id: "priceRange", overlay: "priceRange", label: "Price range", icon: MoveVertical },
      { id: "dateRange", overlay: "dateRange", label: "Date range", icon: MoveHorizontal },
      { id: "measure", overlay: "measure", label: "Measure", icon: Ruler, key: "M" },
      { id: "avwap", overlay: "anchoredVwap", label: "Anchored VWAP", icon: Anchor },
    ],
  },
  {
    id: "notes",
    label: "Text & notes",
    tools: [
      { id: "note", overlay: "note", label: "Text", icon: Type, key: "N" },
      { id: "callout", overlay: "callout", label: "Callout", icon: MessageSquareText },
      { id: "annotation", overlay: "simpleAnnotation", label: "Price note", icon: SquareDashed },
    ],
  },
];

export const ALL_TOOLS = TOOL_GROUPS.flatMap((g) => g.tools);
export const TOOL_BY_ID = Object.fromEntries(ALL_TOOLS.map((t) => [t.id, t])) as Record<string, ToolDef>;
export const TOOL_BY_OVERLAY = Object.fromEntries(ALL_TOOLS.map((t) => [t.overlay, t])) as Record<string, ToolDef>;

/** `KeyboardEvent.code` → tool id. Codes keep working with Alt held and on other keyboard layouts. */
export const TOOL_KEYS: Record<string, string> = Object.fromEntries(ALL_TOOLS.filter((t) => t.key).map((t) => [`Key${t.key}`, t.id]));
