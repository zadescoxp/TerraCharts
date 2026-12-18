"use client";

import type { Chart, Overlay, OverlayCreate, OverlayEvent, OverlayMode } from "klinecharts";
import { prefsApi } from "@/auth/client";
import { ANON_LIMITS, gate, unlimited, useEntitlements } from "@/core/entitlements";
import {
  DEFAULT_STYLE, POSITION_OVERLAYS, TEXT_OVERLAYS, fillStyle, labelStyle, lineStyle,
  type DrawStyle, type DrawingExtend,
} from "./overlays";
import { COLORS, withAlpha } from "./palette";
import { TOOL_BY_ID } from "./tools";

/**
 * Per-chart drawing manager: creates overlays for the active tool, tracks the
 * selection, keeps an undo/redo history and persists drawings per instrument.
 *
 * Anonymous drawings stay on this device. Each signed-in account gets its
 * own cache, hydrated from preferences when the instrument or user changes.
 */
export interface SavedDrawing {
  name: string;
  points: { timestamp: number; value: number }[];
  style: DrawStyle;
  text?: string;
  lock?: boolean;
  visible?: boolean;
}

const writes = new Map<string, Promise<void>>();
const sessionId = () => useEntitlements.getState().user?.id;
const requestFor = (user: string) => ({ headers: { "X-Terra-User": user } });

function validDrawings(value: unknown): value is SavedDrawing[] {
  return Array.isArray(value) && value.every((d: SavedDrawing) =>
    typeof d?.name === "string" && typeof d.style?.color === "string" &&
    Number.isFinite(d.style.width) && Number.isFinite(d.style.fill) &&
    (d.text == null || typeof d.text === "string") &&
    Array.isArray(d.points) && d.points.every(p => Number.isFinite(p?.timestamp) && Number.isFinite(p?.value))
  );
}

export type Magnet = "off" | "weak" | "strong";
const MODE: Record<Magnet, OverlayMode> = { off: "normal", weak: "weak_magnet", strong: "strong_magnet" };

export interface DrawingState {
  activeTool: string | null;
  selectedId: string | null;
  /** id of a text drawing that was just placed and wants its text typed. */
  editTextId: string | null;
  magnet: Magnet;
  locked: boolean;
  hidden: boolean;
  stayInDrawMode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  count: number;
  style: DrawStyle;
}

const GROUP = "terra-drawings";
const KEY = (id: string, user?: string) =>
  user ? `terra:drawings:account:${user}:${id}` : `terra:drawings:v1:${id}`;
const STYLE_KEY = "terra:drawings:style";
const HISTORY_MAX = 100;

export function toKStyles(s: DrawStyle) {
  return {
    line: lineStyle(s),
    polygon: fillStyle(s),
    rect: fillStyle(s),
    circle: fillStyle(s),
    arc: lineStyle(s),
    text: labelStyle(COLORS.text, withAlpha(s.color, 0.85)),
    point: {
      color: s.color,
      borderColor: withAlpha(s.color, 0.35),
      borderSize: 1,
      radius: 4,
      activeColor: s.color,
      activeBorderColor: withAlpha(s.color, 0.35),
      activeBorderSize: 3,
      activeRadius: 5,
    },
  };
}

function readStyle(): DrawStyle {
  try {
    return { ...DEFAULT_STYLE, ...JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}") };
  } catch {
    return DEFAULT_STYLE;
  }
}

export class DrawingManager {
  private chart: Chart;
  private instrumentId: string | null = null;
  private user?: string;
  private revision = 0;
  private history: string[] = [];
  private index = -1;
  private restoring = false;
  private listeners = new Set<() => void>();
  private state: DrawingState;

  constructor(chart: Chart, init: Partial<Pick<DrawingState, "magnet" | "stayInDrawMode">> = {}) {
    this.chart = chart;
    this.state = {
      activeTool: null,
      selectedId: null,
      editTextId: null,
      magnet: init.magnet ?? "off",
      locked: false,
      hidden: false,
      stayInDrawMode: init.stayInDrawMode ?? false,
      canUndo: false,
      canRedo: false,
      count: 0,
      style: typeof window === "undefined" ? DEFAULT_STYLE : readStyle(),
    };
  }

  // ---------- external store ----------
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getState = () => this.state;
  private set(patch: Partial<DrawingState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  // ---------- serialization ----------
  private overlays(): Overlay<DrawingExtend>[] {
    return (this.chart.getOverlays({ groupId: GROUP }) as Overlay<DrawingExtend>[]).filter((o) => o.currentStep === -1);
  }

  serialize(): SavedDrawing[] {
    return this.overlays().map((o) => ({
      name: o.name,
      points: o.points
        .filter((p) => p.timestamp != null && p.value != null)
        .map((p) => ({ timestamp: p.timestamp!, value: p.value! })),
      style: o.extendData?.style ?? DEFAULT_STYLE,
      text: o.extendData?.text,
      lock: o.lock || undefined,
      visible: o.visible === false ? false : undefined,
    }));
  }

  private callbacks(): Partial<OverlayCreate<DrawingExtend>> {
    return {
      onDrawEnd: (e) => this.onDrawEnd(e),
      onPressedMoveEnd: () => this.commit(),
      onSelected: (e) => this.set({ selectedId: e.overlay.id }),
      onDeselected: (e) => {
        if (this.state.selectedId === e.overlay.id) this.set({ selectedId: null });
      },
      // fires before the overlay leaves the store, so snapshot afterwards
      onRemoved: () => {
        if (!this.restoring) queueMicrotask(() => this.commit());
      },
      onRightClick: (e) => {
        (e as OverlayEvent<DrawingExtend> & { preventDefault?: () => void }).preventDefault?.();
        this.set({ selectedId: e.overlay.id });
      },
    };
  }

  private create(d: SavedDrawing) {
    this.chart.createOverlay({
      name: d.name,
      groupId: GROUP,
      points: d.points,
      lock: d.lock ?? this.state.locked,
      visible: d.visible ?? !this.state.hidden,
      mode: MODE[this.state.magnet],
      styles: toKStyles(d.style) as never,
      extendData: { style: d.style, text: d.text },
      ...this.callbacks(),
    } as OverlayCreate);
  }

  private restore(list: SavedDrawing[]) {
    this.restoring = true;
    this.chart.removeOverlay({ groupId: GROUP });
    for (const d of list) this.create(d);
    this.restoring = false;
    this.set({ selectedId: null, count: list.length });
  }

  // ---------- history + persistence ----------
  private commit() {
    if (this.restoring || !this.instrumentId) return;
    const list = this.serialize();
    const snap = JSON.stringify(list);
    if (this.history[this.index] === snap) return;
    this.history = this.history.slice(0, this.index + 1);
    this.history.push(snap);
    if (this.history.length > HISTORY_MAX) this.history.shift();
    this.index = this.history.length - 1;
    this.persist(list);
    this.set({ canUndo: this.index > 0, canRedo: false, count: list.length });
  }

  private cache(key: string, list: SavedDrawing[]) {
    try {
      if (list.length) localStorage.setItem(key, JSON.stringify(list));
      else localStorage.removeItem(key);
    } catch {
      // Storage full or disabled.
    }
  }

  private persist(list: SavedDrawing[]) {
    const { instrumentId, user } = this;
    if (!instrumentId || user !== sessionId()) return;
    this.revision++;
    const key = KEY(instrumentId, user);
    this.cache(key, list);
    if (!user) return;
    // Serialize writes so a slower request cannot undo a later edit.
    const pending = Promise.resolve(writes.get(key)).then(async () => {
      if (user === sessionId()) await prefsApi.put(`drawings:${instrumentId}`, list, requestFor(user));
    }).catch(() => {
      // Offline or expired session. Keep the account-local copy.
    }).finally(() => {
      if (writes.get(key) === pending) writes.delete(key);
    });
    writes.set(key, pending);
  }

  private resetHistory(list: SavedDrawing[]) {
    this.restore(list);
    this.history = [JSON.stringify(list)];
    this.index = 0;
    this.set({ canUndo: false, canRedo: false, editTextId: null });
  }

  unload() {
    this.revision++;
    this.instrumentId = null;
  }

  async load(instrumentId: string) {
    const user = sessionId();
    if (this.instrumentId === instrumentId && this.user === user) return;
    const revision = ++this.revision;
    this.instrumentId = instrumentId;
    this.user = user;
    this.cancel();
    const key = KEY(instrumentId, user);
    let list: unknown;
    try {
      list = JSON.parse(localStorage.getItem(key) ?? "[]");
    } catch {
      // Ignore inaccessible or corrupt local data.
    }
    this.resetHistory(validDrawings(list) ? list : []);
    if (!user) return;
    await writes.get(key);
    if (revision !== this.revision || sessionId() !== user) return;
    const pref = await prefsApi.get(`drawings:${instrumentId}`, requestFor(user)).catch(() => null);
    if (revision !== this.revision || sessionId() !== user || this.state.activeTool || !pref) return;
    if (validDrawings(pref.value)) {
      this.resetHistory(pref.value);
      this.cache(key, pref.value);
    }
  }

  undo = () => {
    if (this.index <= 0) return;
    this.index--;
    const list = JSON.parse(this.history[this.index]) as SavedDrawing[];
    this.restore(list);
    this.persist(list);
    this.set({ canUndo: this.index > 0, canRedo: true });
  };

  redo = () => {
    if (this.index >= this.history.length - 1) return;
    this.index++;
    const list = JSON.parse(this.history[this.index]) as SavedDrawing[];
    this.restore(list);
    this.persist(list);
    this.set({ canUndo: true, canRedo: this.index < this.history.length - 1 });
  };

  // ---------- tools ----------
  /** Guests get a few drawings per market; one more opens the sign-in prompt. */
  private mayAdd() {
    return this.state.count < ANON_LIMITS.drawings || gate("drawings");
  }

  startTool = (toolId: string | null) => {
    this.cancel();
    if (!toolId) return this.set({ activeTool: null });
    const tool = TOOL_BY_ID[toolId];
    if (!tool || !this.mayAdd()) return;
    const s = this.state.style;
    this.chart.createOverlay({
      name: tool.overlay,
      groupId: GROUP,
      mode: MODE[this.state.magnet],
      lock: false,
      visible: true,
      styles: toKStyles(s) as never,
      extendData: { style: s, text: TEXT_OVERLAYS.has(tool.overlay) ? (tool.overlay === "note" ? "Text" : "Callout") : undefined },
      ...this.callbacks(),
    } as OverlayCreate);
    if (this.state.hidden) this.setHidden(false);
    this.set({ activeTool: toolId });
  };

  private onDrawEnd(e: OverlayEvent<DrawingExtend>) {
    const o = e.overlay;
    if (POSITION_OVERLAYS.has(o.name) && o.points.length === 2) {
      const [p0, p1] = o.points;
      this.chart.overrideOverlay({
        id: o.id,
        points: [p0, p1, { timestamp: p1.timestamp, value: 2 * (p0.value ?? 0) - (p1.value ?? 0) }],
      });
    }
    const tool = this.state.activeTool;
    const isText = TEXT_OVERLAYS.has(o.name);
    // let the overlay finish before committing / starting the next one
    queueMicrotask(() => {
      this.commit();
      if (isText) this.set({ editTextId: o.id, selectedId: o.id });
      // A pencil keeps writing until it is put down. Stop quietly at the guest limit.
      const again = this.state.stayInDrawMode || tool === "brush";
      if (again && tool && !isText && (unlimited() || this.state.count < ANON_LIMITS.drawings)) this.startTool(tool);
      else this.set({ activeTool: null });
    });
  }

  /** Esc: abandon a drawing in progress and drop the active tool. */
  cancel = () => {
    const inProgress = (this.chart.getOverlays({ groupId: GROUP }) as Overlay[]).filter((o) => o.currentStep !== -1);
    if (inProgress.length) {
      this.restoring = true;
      for (const o of inProgress) this.chart.removeOverlay({ id: o.id });
      this.restoring = false;
    }
    if (this.state.activeTool) this.set({ activeTool: null });
  };

  removeSelected = () => {
    const id = this.state.selectedId;
    if (!id) return false;
    this.restoring = true;
    this.chart.removeOverlay({ id });
    this.restoring = false;
    this.set({ selectedId: null, editTextId: null });
    this.commit();
    return true;
  };

  removeAll = () => {
    this.cancel();
    this.restoring = true;
    this.chart.removeOverlay({ groupId: GROUP });
    this.restoring = false;
    this.set({ selectedId: null });
    this.commit();
  };

  setMagnet = (magnet: Magnet) => {
    for (const o of this.overlays()) this.chart.overrideOverlay({ id: o.id, mode: MODE[magnet] });
    this.set({ magnet });
  };

  setLocked = (locked: boolean) => {
    for (const o of this.overlays()) this.chart.overrideOverlay({ id: o.id, lock: locked });
    this.set({ locked });
    this.commit();
  };

  setHidden = (hidden: boolean) => {
    for (const o of this.overlays()) this.chart.overrideOverlay({ id: o.id, visible: !hidden });
    this.set({ hidden });
  };

  setStayInDrawMode = (v: boolean) => this.set({ stayInDrawMode: v });

  getOverlay(id: string | null) {
    if (!id) return null;
    return (this.chart.getOverlays({ id }) as Overlay<DrawingExtend>[])[0] ?? null;
  }

  /** Apply a style patch to a drawing (and remember it as the default for new ones). */
  setStyle = (id: string, patch: Partial<DrawStyle>) => {
    const o = this.getOverlay(id);
    if (!o) return;
    const style = { ...DEFAULT_STYLE, ...(o.extendData?.style ?? {}), ...patch };
    this.chart.overrideOverlay({ id, styles: toKStyles(style) as never, extendData: { ...o.extendData, style } });
    try {
      localStorage.setItem(STYLE_KEY, JSON.stringify(style));
    } catch {
      /* ignore */
    }
    this.set({ style });
    this.commit();
  };

  setText = (id: string, text: string) => {
    const o = this.getOverlay(id);
    if (!o) return;
    this.chart.overrideOverlay({ id, extendData: { ...o.extendData, style: o.extendData?.style ?? DEFAULT_STYLE, text } });
    this.commit();
  };

  doneEditingText = () => this.set({ editTextId: null });

  toggleLockOne = (id: string) => {
    const o = this.getOverlay(id);
    if (!o) return;
    this.chart.overrideOverlay({ id, lock: !o.lock });
    this.commit();
    this.set({});
  };

  clone = (id: string) => {
    const o = this.getOverlay(id);
    if (!o || !this.mayAdd()) return;
    const d = this.serialize().find((_, i) => this.overlays()[i]?.id === id);
    if (!d) return;
    const period = this.chart.getPeriod();
    const bar = this.chart.getDataList();
    const dt = bar.length > 1 ? bar[bar.length - 1].timestamp - bar[bar.length - 2].timestamp : 60_000;
    void period;
    this.create({ ...d, points: d.points.map((p) => ({ ...p, timestamp: p.timestamp + dt * 5 })) });
    this.commit();
  };
}
