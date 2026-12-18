import type { LinkChannel } from "@/core/workspace";
import type { Resolution } from "@/core/types";
import type { Magnet } from "@/charting/drawings";
import { INDICATOR_BY_NAME } from "@/charting/catalog";
import type { ChartSettings, ChartType, Scale } from "./theme";

/** One indicator on a chart, persisted in panel params. */
export interface IndicatorState {
  /** Stable id, also the KLineChart indicator id. */
  uid: string;
  name: string;
  params?: number[];
  pane: "main" | "sub";
  /** Line colours by line-figure index. */
  colors?: string[];
  hidden?: boolean;
}

export interface CompareState {
  id: string;
  color: string;
}

/** Everything a chart window remembers; saved with the layout. */
export interface ChartParams {
  channel: LinkChannel;
  resolution: Resolution;
  favorites?: Resolution[];
  chartType?: ChartType;
  scale?: Scale;
  /** Legacy layouts stored plain names. */
  indicators?: (IndicatorState | string)[];
  compare?: CompareState[];
  settings?: Partial<ChartSettings>;
  magnet?: Magnet;
  stayInDrawMode?: boolean;
  /** Last tool used per toolbar group. */
  tools?: Record<string, string>;
  [k: string]: unknown;
}

export const DEFAULT_FAVORITES: Resolution[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
export const ALL_RES: Resolution[] = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "1w"];

export const newUid = (name: string) => `${name}_${Math.random().toString(36).slice(2, 8)}`;

export function normalizeIndicators(list: ChartParams["indicators"]): IndicatorState[] {
  if (!list) return [{ uid: "VOL_default", name: "VOL", pane: "sub" }];
  return list.map((x) => (typeof x === "string" ? { uid: `${x}_legacy`, name: x, pane: INDICATOR_BY_NAME[x]?.pane ?? "sub" } : x));
}
