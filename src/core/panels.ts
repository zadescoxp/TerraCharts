import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import type { DockSide } from "./docks";

/** Props every panel receives from the window manager. */
export interface PanelProps<P = Record<string, unknown>> {
  /** dockview panel id */
  panelId: string;
  /** Params saved with the layout (instrument, resolution, ...). */
  params: P;
  /** Merge-update this panel's saved params. */
  updateParams: (patch: Partial<P>) => void;
  /** Rename the tab. */
  setTitle: (title: string) => void;
  /** Set when shown beside the windows instead of as one. */
  dock?: DockSide;
}

export type PanelCategory = "charts" | "futures" | "options" | "market" | "paper" | "tools";

export interface PanelDefinition<P = Record<string, unknown>> {
  /** Stable id, used in saved layouts. Never rename once shipped. */
  id: string;
  title: string;
  category: PanelCategory;
  icon: LucideIcon;
  description: string;
  /** Lazily-imported component. */
  component: ComponentType<PanelProps<P>>;
  defaultParams?: P;
  /** Opens in this dock, so nothing on screen is covered. On a phone the side dock is a window. */
  dock?: DockSide;
  /** Search keywords for Cmd+K. */
  keywords?: string[];
}

/**
 * Global registry. Each workstream registers its panels from
 * `src/panels/index.ts` (one import line per panel module). Panel modules call
 * `registerPanel` at import time.
 */
const registry = new Map<string, PanelDefinition<any>>();

export function registerPanel<P>(def: PanelDefinition<P>) {
  registry.set(def.id, def as PanelDefinition<any>);
}

export function getPanel(id: string) {
  return registry.get(id);
}

export function listPanels() {
  return [...registry.values()];
}
