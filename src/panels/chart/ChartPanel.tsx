"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { init, dispose, type Chart, type Indicator, type KLineData, type PeriodType } from "klinecharts";
import { ArrowLeftRight, BellPlus, PencilRuler, Camera, Layers, Settings2, Sigma, X } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { ANON_LIMITS, gate, useEntitlements, useGuest } from "@/core/entitlements";
import type { BackfillResponse, Candle, Resolution } from "@/core/types";
import { getSettings, useSettings, zoneOf, type Settings } from "@/core/settings";
import { openAlertForm, useAlerts } from "@/alerts/store";
import { ChartTrading, useTradesOnChart } from "@/paper/ChartTrading";
import { openPaper } from "@/paper/store";
import { closeDock, useDocks } from "@/core/docks";
import { useInstrument, loadInstruments } from "@/data/instruments";
import { RESOLUTION_MS } from "@/core/types";
import { subscribeKlines } from "@/data/live/klines";
import { usePalette } from "@/shell/palette";
import "@/charting/overlays";
import { INDICATOR_BY_NAME, type DerivsExtend } from "@/charting/indicators";
import { DrawingManager } from "@/charting/drawings";
import { TOOL_KEYS } from "@/charting/tools";
import { registerChart, setActiveChart, isActiveChart } from "@/charting/active";
import { refreshHeads, subscribeSeries, type SeriesKind } from "@/charting/series-client";
import { COLORS } from "@/charting/palette";
import { ChannelDot, InstrumentButton, Toolbar } from "../common/PanelToolbar";
import { buildStyles, DEFAULT_SETTINGS, type ChartSettings, type ChartType, type Scale } from "./theme";
import { DEFAULT_FAVORITES, newUid, normalizeIndicators, type ChartParams, type IndicatorState } from "./types";
import { DrawingToolbar } from "./DrawingToolbar";
import { DrawingStyleBar } from "./DrawingStyleBar";
import { IndicatorDialog } from "./IndicatorDialog";
import { IndicatorSettings, type LineInfo } from "./IndicatorSettings";
import { ChartSettingsDialog, ChartTypeMenu, ResolutionPicker } from "./Chrome";
import { Divider, IconBtn, cx } from "./ui";
import { usePhone } from "@/core/phone";
import { LogoLoader } from "@/shell/LogoLoader";

export type { ChartParams } from "./types";

const PERIOD: Record<Resolution, { type: PeriodType; span: number }> = {
  "1m": { type: "minute", span: 1 }, "3m": { type: "minute", span: 3 }, "5m": { type: "minute", span: 5 },
  "15m": { type: "minute", span: 15 }, "30m": { type: "minute", span: 30 }, "1h": { type: "hour", span: 1 },
  "2h": { type: "hour", span: 2 }, "4h": { type: "hour", span: 4 }, "6h": { type: "hour", span: 6 },
  "12h": { type: "hour", span: 12 }, "1d": { type: "day", span: 1 }, "1w": { type: "week", span: 1 },
};
const resOf = (p: { type: PeriodType; span: number }) =>
  (Object.entries(PERIOD).find(([, v]) => v.type === p.type && v.span === p.span)?.[0] ?? "1h") as Resolution;

/** Backfilled series each derivatives indicator reads (for live refresh subscriptions). */
const DERIV_KINDS: Record<string, SeriesKind[]> = {
  LIQ: ["liquidations"], OI: ["oi"], FUNDING: ["funding"], PFUNDING: ["premium"], LSR: ["lsr"], CVD: ["taker"], BASIS: ["index"],
};
const COMPARE_COLORS = [COLORS.teal, COLORS.violet, COLORS.amber, "#4c8dff", "#e8e9ec"];
const SCALE_AXIS: Record<Scale, string> = { normal: "normal", log: "logarithm", percent: "percentage" };
const PAGE = 1000;

const toK = (c: Candle): KLineData => ({
  timestamp: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, turnover: c.turnover,
});

/** Heikin Ashi transform of a contiguous chunk (seeded from `prev` when given). */
function heikin(bars: KLineData[], prev?: KLineData | null): KLineData[] {
  const out: KLineData[] = [];
  let p = prev ?? null;
  for (const b of bars) {
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = p ? (p.open + p.close) / 2 : (b.open + b.close) / 2;
    const h: KLineData = { ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) };
    out.push(h);
    p = h;
  }
  return out;
}

/** Heikin Ashi halves the seed error each bar. Overlap full pages so it
 * decays below price precision before the first displayed candle. */
function chartPage(page: BackfillResponse<Candle>, isHA: boolean, before = Infinity) {
  const bars = page.data.filter((bar) => bar.time < before).map(toK);
  if (!isHA) return bars;
  const warmup = page.hasMore && bars.length === PAGE ? 52 : 0;
  return heikin(bars).slice(warmup);
}

async function fetchBars(instrumentId: string, res: Resolution, end?: number, limit = PAGE) {
  const qs = new URLSearchParams({ instrument: instrumentId, res, limit: String(limit) });
  if (end) qs.set("end", String(end));
  const r = await fetch(`/api/backfill/klines?${qs}`);
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()) as BackfillResponse<Candle>;
}

/** Keep the price pane dominant: sub panes share ~45% of the height. */
function fitPanes(chart: Chart) {
  const H = chart.getSize()?.height ?? 600;
  const panes = (chart.getPaneOptions() as { id: string }[]).filter((p) => p.id !== "candle_pane" && p.id !== "x_axis_pane");
  if (!panes.length) return;
  const h = Math.round(Math.max(48, Math.min(120, (H * 0.45) / panes.length)));
  chart.setPaneOptions({ id: "candle_pane", minHeight: Math.min(240, H * 0.4) });
  for (const p of panes) chart.setPaneOptions({ id: p.id, height: h, minHeight: 36 });
}

/** The app-wide look, with whatever this chart sets for itself on top. */
function chartSettings(app: Settings, own?: Partial<ChartSettings>): ChartSettings {
  const { upColor, downColor, grid, timezone, lastPriceLine, highLowMarks } = app;
  return { ...DEFAULT_SETTINGS, upColor, downColor, grid, timezone, lastPriceLine, highLowMarks, ...own };
}

const ALERT_GROUP = "terra-alerts";

export default function ChartPanel({ panelId, params, updateParams, setTitle }: PanelProps<ChartParams>) {
  const phone = usePhone();
  const [drawing, setDrawing] = useState(false);
  const channel = (params.channel ?? "terra") as LinkChannel;
  const res = (params.resolution ?? "1h") as Resolution;
  const chartType = (params.chartType ?? "candles") as ChartType;
  const scale = (params.scale ?? "normal") as Scale;
  const favorites = params.favorites ?? DEFAULT_FAVORITES;
  const appSettings = useSettings((s) => s);
  const settings = useMemo<ChartSettings>(() => chartSettings(appSettings, params.settings), [appSettings, params.settings]);
  const guest = useGuest();
  // A saved layout can hold more than a guest may use.
  const indicators = useMemo(() => {
    const all = normalizeIndicators(params.indicators);
    if (!guest) return all;
    let n = 0;
    return all.filter((i) => INDICATOR_BY_NAME[i.name]?.free || n++ < ANON_LIMITS.indicatorsPerChart);
  }, [params.indicators, guest]);
  const compare = useMemo(() => (guest ? [] : (params.compare ?? [])), [params.compare, guest]);
  const instrumentId = useWorkspace((s) => s.channels[channel]);
  const allInstruments = useWorkspace((s) => s.instruments);
  const inst = useInstrument(instrumentId);
  const isHA = chartType === "heikin";

  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const [dm, setDm] = useState<DrawingManager | null>(null);
  const [chart, setChart] = useState<Chart | null>(null);
  const [status, setStatus] = useState("");
  const [filling, setFilling] = useState(true); // no candles yet
  const [indOpen, setIndOpen] = useState(false);
  const [editUid, setEditUid] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editLines, setEditLines] = useState<LineInfo[]>([]);
  const dmRef = useRef<DrawingManager | null>(null);

  // Latest values for callbacks registered once.
  const live = useRef({ params, updateParams, indicators, compare, instrumentId });
  useEffect(() => {
    live.current = { params, updateParams, indicators, compare, instrumentId };
  });

  useEffect(() => {
    loadInstruments().catch(() => setStatus("Could not load instruments"));
  }, []);

  // ---------- indicator list operations ----------
  const setIndicators = useCallback((next: IndicatorState[]) => live.current.updateParams({ indicators: next }), []);

  const addIndicator = useCallback(
    (name: string) => {
      const def = INDICATOR_BY_NAME[name];
      if (!def) return;
      if (def.drawingTool) {
        setIndOpen(false);
        dmRef.current?.startTool(def.drawingTool === "anchoredVwap" ? "avwap" : def.drawingTool);
        return;
      }
      const cur = live.current.indicators;
      const counted = cur.filter((i) => !INDICATOR_BY_NAME[i.name]?.free).length;
      if (!def.free && counted >= ANON_LIMITS.indicatorsPerChart && !gate("extra-indicator")) return;
      setIndicators([...cur, { uid: newUid(name), name, pane: def.pane }]);
    },
    [setIndicators],
  );
  const removeIndicator = useCallback(
    (uid: string) => {
      if (uid.startsWith("cmp_")) {
        const id = uid.slice(4);
        live.current.updateParams({ compare: live.current.compare.filter((c) => c.id !== id) });
        return;
      }
      setIndicators(live.current.indicators.filter((i) => i.uid !== uid));
    },
    [setIndicators],
  );
  const toggleIndicator = useCallback(
    (uid: string) => setIndicators(live.current.indicators.map((i) => (i.uid === uid ? { ...i, hidden: !i.hidden } : i))),
    [setIndicators],
  );
  const patchIndicator = useCallback(
    (uid: string, patch: Partial<IndicatorState>) =>
      setIndicators(live.current.indicators.map((i) => (i.uid === uid ? { ...i, ...patch } : i))),
    [setIndicators],
  );

  /** Open the settings editor, reading the indicator's line figures from the chart. */
  const openEdit = useCallback((uid: string) => {
    const chart = chartRef.current;
    const ind = chart?.getIndicators({ id: uid })[0];
    let lines: LineInfo[] = [];
    if (chart && ind) {
      const defaults = chart.getStyles().indicator.lines;
      const own = (ind.styles?.lines ?? []) as { color?: string }[];
      lines = ind.figures
        .filter((f) => f.type === "line")
        .map((f, i) => ({ title: f.title ?? f.key, color: own[i]?.color ?? defaults[i % defaults.length].color }));
    }
    setEditLines(lines);
    setEditUid(uid);
  }, []);

  // ---------- create the chart once ----------
  useEffect(() => {
    if (!el.current) return;
    const node = el.current;
    dispose(node);
    const s0 = chartSettings(getSettings(), live.current.params.settings);
    const chart = init(node, {
      styles: buildStyles(s0, (live.current.params.chartType ?? "candles") as ChartType),
      timezone: zoneOf(s0.timezone),
      locale: "en-US",
    })!;
    chartRef.current = chart;
    if (process.env.NODE_ENV === "development") {
      node.dispatchEvent(new CustomEvent("terra:chart-ready", { detail: chart, bubbles: true }));
    }
    const manager = new DrawingManager(chart, {
      magnet: live.current.params.magnet,
      stayInDrawMode: live.current.params.stayInDrawMode,
    });
    dmRef.current = manager;
    setDm(manager);
    setChart(chart);

    const onFeature = (data?: unknown) => {
      const d = data as { indicator?: Indicator; feature?: { id: string } } | undefined;
      const id = d?.indicator?.id;
      if (!id || !d?.feature) return;
      if (d.feature.id === "close") removeIndicator(id);
      else if (d.feature.id === "eye") {
        if (id.startsWith("cmp_")) return;
        toggleIndicator(id);
      } else if (d.feature.id === "settings") {
        if (!id.startsWith("cmp_")) openEdit(id);
      }
    };
    chart.subscribeAction("onIndicatorTooltipFeatureClick", onFeature);

    let lastH = 0;
    const ro = new ResizeObserver(() => {
      chart.resize();
      const h = node.clientHeight;
      if (Math.abs(h - lastH) > 40) {
        lastH = h;
        fitPanes(chart);
      }
    });
    ro.observe(node);
    const heads = setInterval(refreshHeads, 30_000);
    return () => {
      clearInterval(heads);
      ro.disconnect();
      chart.unsubscribeAction("onIndicatorTooltipFeatureClick", onFeature);
      manager.unload();
      dispose(node);
      chartRef.current = null;
      dmRef.current = null;
      setChart(null);
    };
  }, [removeIndicator, toggleIndicator, openEdit]);

  // ---------- data: backfill + live, paging older on scroll ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !inst) return;
    setTitle(`${inst.base} · ${res}`);
    let unsub: (() => void) | null = null;
    let gen = 0;
    let failures = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    chart.setDataLoader({
      getBars: async ({ type, timestamp, period, callback }) => {
        const r = resOf(period);
        const my = type === "init" ? ++gen : gen;
        try {
          if (type === "init") {
            setFilling(true);
            setStatus("");
            const b = await fetchBars(inst.id, r);
            if (my !== gen) return;
            const bars = chartPage(b, isHA);
            // KLineChart v10: "forward" = older bars (left edge), "backward" = newer.
            callback(bars, { forward: b.hasMore, backward: false });
            failures = 0;
            setFilling(false);
            setStatus("");
          } else if (type === "forward" && timestamp) {
            setStatus("Loading history…");
            let b: Awaited<ReturnType<typeof fetchBars>> | undefined;
            for (let i = 0; !b; i++) {
              try {
                b = await fetchBars(inst.id, r, timestamp);
              } catch (e) {
                if (i === 2 || my !== gen) throw e;
                await pause(1000 * 3 ** i);
              }
            }
            if (my !== gen) return;
            const bars = chartPage(b, isHA, timestamp);
            callback(bars, { forward: b.hasMore && bars.length > 0, backward: false });
            setStatus("");
          } else callback([], false);
        } catch (e) {
          if (my !== gen) return;
          console.warn("[chart] backfill", e);
          if (type === "init") {
            const wait = Math.min(60, 5 * 2 ** failures++);
            setStatus(`${inst.venue} did not return candles. Trying again in ${wait}s`);
            callback([], false);
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => chart.resetData(), wait * 1000);
          } else {
            // Leave paging open: one failed page must not end the history.
            setStatus("Older candles did not load. Scroll back to try again");
            callback([], { forward: true, backward: false });
          }
        }
      },
      subscribeBar: ({ period, callback }) => {
        unsub?.();
        const r = resOf(period);
        let off = false;
        const apply = (c: Candle) => {
          const k = toK(c);
          if (!isHA) return callback(k);
          const list = chart.getDataList();
          let prev = list.at(-1) ?? null;
          if (prev && prev.timestamp === k.timestamp) prev = list.at(-2) ?? null;
          callback(heikin([k], prev)[0]);
        };
        // After a dropped connection, fetch the bars that closed meanwhile before
        // drawing new ones: the chart only appends, so a late bar would be lost.
        let held: Candle[] | null = null;
        const refill = async () => {
          const last = chart.getDataList().at(-1)?.timestamp;
          if (held || last == null) return;
          const missed = Math.ceil((Date.now() - last) / RESOLUTION_MS[r]) + 2;
          if (missed > PAGE) return chart.resetData();
          held = [];
          for (let i = 0; !off; i++) {
            try {
              const page = await fetchBars(inst.id, r, undefined, Math.max(10, missed));
              if (off) return;
              for (const c of page.data) if (c.time >= last) apply(c);
              break;
            } catch {
              if (i === 0) setStatus("Reconnected. Fetching missed candles…");
              await pause(Math.min(30_000, 2000 * 2 ** i));
            }
          }
          const waiting = held;
          held = null;
          if (off) return;
          const newest = chart.getDataList().at(-1)?.timestamp ?? 0;
          for (const c of waiting) if (c.time >= newest) apply(c);
          setStatus("");
        };
        const stop = subscribeKlines(inst, r, (c) => (held ? void held.push(c) : apply(c)), () => void refill());
        unsub = () => {
          off = true;
          stop();
        };
      },
      unsubscribeBar: () => {
        unsub?.();
        unsub = null;
      },
    });
    chart.setSymbol({
      ticker: inst.id,
      name: `${inst.label} · ${inst.venue[0].toUpperCase()}${inst.venue.slice(1)}`,
      pricePrecision: inst.pricePrecision,
      volumePrecision: 3,
    });
    chart.setPeriod(PERIOD[res]);
    return () => {
      gen++;
      clearTimeout(retryTimer);
      unsub?.();
    };
  }, [inst, res, isHA, setTitle, dm]);

  const userId = useEntitlements((s) => s.user?.id);
  useEffect(() => {
    if (!dm || !inst?.id) return;
    void dm.load(inst.id);
    return () => dm.unload();
  }, [dm, inst?.id, userId]);

  // ---------- alert levels ----------
  const alerts = useAlerts();
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !inst) return;
    for (const a of alerts) {
      if (a.deleted || a.status !== "active" || a.metric !== "price" || a.instrumentId !== inst.id) continue;
      chart.createOverlay({
        name: "alertLevel", groupId: ALERT_GROUP, lock: true, points: [{ value: a.value }],
        extendData: a.value.toFixed(inst.pricePrecision),
      });
    }
    return () => void chart.removeOverlay({ groupId: ALERT_GROUP });
  }, [alerts, inst, dm]);

  // ---------- paper trading ----------
  const orders = useTradesOnChart(inst);
  const trading = useDocks((s) => s.bottom.open);
  /** A right-click then belongs to the drawing. */
  const drawingBusy = useCallback(() => {
    const s = dmRef.current?.getState();
    return !!s && (!!s.selectedId || !!s.activeTool);
  }, []);

  // ---------- styles / timezone / scale ----------
  useEffect(() => {
    chartRef.current?.setStyles(buildStyles(settings, chartType, inst?.pricePrecision ?? 2, phone, orders));
  }, [settings, chartType, inst?.pricePrecision, dm, phone, orders]);

  useEffect(() => {
    chartRef.current?.setTimezone(zoneOf(settings.timezone));
  }, [settings.timezone, dm]);

  useEffect(() => {
    chartRef.current?.overrideYAxis({ paneId: "candle_pane", name: SCALE_AXIS[scale], gap: { top: 84, bottom: 0.08 } } as never);
  }, [scale, dm]);

  // ---------- indicators + compare overlays ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !inst) return;
    const wanted = new Map<string, () => void>();
    const existing = new Map(chart.getIndicators().map((i) => [i.id, i]));

    for (const ind of indicators) {
      const def = INDICATOR_BY_NAME[ind.name];
      const paneId = ind.pane === "main" ? "candle_pane" : `pane_${ind.uid}`;
      const ext: DerivsExtend | undefined = def?.derivs ? { instrumentId: inst.id, res, v: 0 } : undefined;
      const liqSource = inst.kind !== "perp" ? undefined :
        inst.venue === "bybit" ? "recorded" :
        inst.venue === "binance" ? "sampled" :
        inst.venue === "okx" && inst.linear ? "recent" :
        inst.venue === "gate" && res !== "1m" && res !== "3m" ? "Gate" : undefined;
      const label = ind.name === "LIQ"
        ? { shortName: liqSource ? `Liquidations USD (${liqSource})` : "Liquidations unavailable" }
        : ind.name === "OI"
        ? { shortName: `Open Interest (${inst.venue === "bybit" || inst.venue === "okx" ? inst.base : "USD"})` }
        : {};
      const styles = ind.colors?.length ? { lines: ind.colors.map((color) => ({ color })) } : undefined;
      wanted.set(ind.uid, () => {
        const cur = existing.get(ind.uid);
        if (cur && cur.paneId !== paneId) {
          chart.removeIndicator({ id: ind.uid });
        } else if (cur) {
          const prevExt = cur.extendData as DerivsExtend | undefined;
          chart.overrideIndicator({
            id: ind.uid,
            name: ind.name,
            ...label,
            ...(ind.params ? { calcParams: ind.params } : {}),
            visible: !ind.hidden,
            ...(styles ? { styles: styles as never } : {}),
            ...(ext && (prevExt?.instrumentId !== ext.instrumentId || prevExt?.res !== ext.res) ? { extendData: ext } : {}),
          });
          return;
        }
        chart.createIndicator(
          {
            id: ind.uid,
            name: ind.name,
            ...label,
            paneId,
            ...(ind.params ? { calcParams: ind.params } : {}),
            visible: !ind.hidden,
            ...(styles ? { styles: styles as never } : {}),
            ...(ext ? { extendData: ext } : {}),
          },
          ind.pane === "main",
        );
      });
    }
    for (const c of compare) {
      const uid = `cmp_${c.id}`;
      const other = allInstruments[c.id];
      const ext = { instrumentId: c.id, res, v: 0, color: c.color, label: other?.label ?? c.id };
      wanted.set(uid, () => {
        const cur = existing.get(uid);
        const prevExt = cur?.extendData as DerivsExtend | undefined;
        if (cur) {
          if (prevExt?.res !== res) chart.overrideIndicator({ id: uid, name: "CMP", extendData: ext });
          return;
        }
        chart.createIndicator(
          {
            id: uid,
            name: "CMP",
            shortName: `${other?.base ?? c.id} · ${other?.venue ?? ""}`,
            paneId: "candle_pane",
            extendData: ext,
            styles: { lines: [{ color: c.color, size: 1.5 }] } as never,
          },
          true,
        );
      });
    }
    for (const [id, i] of existing) if (!wanted.has(id)) chart.removeIndicator({ id, paneId: i.paneId });
    for (const fn of wanted.values()) fn();
    fitPanes(chart);
  }, [indicators, compare, inst, res, allInstruments, dm]);

  // Live refresh of backfilled series → recalc the indicators that use them.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !inst) return;
    const bump = (id: string) => {
      const cur = chart.getIndicators({ id })[0];
      if (!cur) return;
      const ext = cur.extendData as DerivsExtend;
      chart.overrideIndicator({ id, name: cur.name, extendData: { ...ext, v: (ext?.v ?? 0) + 1 } });
    };
    const offs: (() => void)[] = [];
    for (const ind of indicators) {
      for (const k of DERIV_KINDS[ind.name] ?? []) offs.push(subscribeSeries(k, inst.id, res, () => bump(ind.uid)));
    }
    for (const c of compare) offs.push(subscribeSeries("close", c.id, res, () => bump(`cmp_${c.id}`)));
    return () => offs.forEach((f) => f());
  }, [indicators, compare, inst, res, dm]);

  // Persist drawing toggles that live in panel params.
  useEffect(() => {
    if (!dm) return;
    return dm.subscribe(() => {
      const s = dm.getState();
      const p = live.current.params;
      if (s.magnet !== (p.magnet ?? "off") || s.stayInDrawMode !== !!p.stayInDrawMode) {
        live.current.updateParams({ magnet: s.magnet, stayInDrawMode: s.stayInDrawMode });
      }
    });
  }, [dm]);

  // ---------- actions ----------
  const pickInstrument = usePalette((s) => s.pickInstrument);
  const openCompare = useCallback(() => {
    if (!gate("compare")) return;
    pickInstrument((i) => {
      const cur = live.current.compare;
      if (cur.some((c) => c.id === i.id) || i.id === instrumentId) return;
      const color = COMPARE_COLORS[cur.length % COMPARE_COLORS.length];
      live.current.updateParams({ compare: [...cur, { id: i.id, color }] });
    }, ["perp", "future"]);
  }, [pickInstrument, instrumentId]);

  const screenshot = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const url = chart.getConvertPictureUrl(true, "png", COLORS.surface);
    const a = document.createElement("a");
    a.href = url;
    a.download = `terracharts-${inst?.base ?? "chart"}-${res}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.png`;
    a.click();
  }, [inst, res]);

  // ⌘K controller
  useEffect(() => {
    return registerChart({
      panelId,
      openIndicators: () => setIndOpen(true),
      addIndicator,
      startTool: (id) => dmRef.current?.startTool(id),
      setResolution: (r) => live.current.updateParams({ resolution: r }),
      setChartType: (t) => live.current.updateParams({ chartType: t as ChartType }),
      setScale: (s) => live.current.updateParams({ scale: s }),
      screenshot,
      openSettings: () => setSettingsOpen(true),
      openCompare,
      undo: () => dmRef.current?.undo(),
      redo: () => dmRef.current?.redo(),
      removeAllDrawings: () => dmRef.current?.removeAll(),
    });
  }, [panelId, addIndicator, screenshot, openCompare]);

  // Keyboard shortcuts (active chart only, never while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const m = dmRef.current;
      if (!m || !isActiveChart(panelId)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      const single = !mod && !e.altKey && !e.shiftKey && !e.repeat;
      if (TOOL_KEYS[e.code] && !mod && !e.shiftKey && (e.altKey || (single && getSettings().toolKeys))) {
        e.preventDefault();
        m.startTool(TOOL_KEYS[e.code]);
      } else if (single && e.key === "/") {
        e.preventDefault();
        setIndOpen(true);
      } else if (single && e.code === "KeyA" && live.current.instrumentId) {
        e.preventDefault();
        openAlertForm(live.current.instrumentId);
      } else if (e.key === "Escape") {
        m.cancel();
      } else if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        if (m.removeSelected()) e.preventDefault();
      } else if (mod && e.code === "KeyZ") {
        e.preventDefault();
        if (e.shiftKey) m.redo();
        else m.undo();
      } else if (mod && e.code === "KeyY") {
        e.preventDefault();
        m.redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelId]);

  // ---------- settings dialog data ----------
  const editing = indicators.find((i) => i.uid === editUid) ?? null;
  const activeChips = indicators.filter((i) => i.name !== "VOL");

  return (
    <div className="flex h-full flex-col" onPointerDownCapture={() => setActiveChart(panelId)}>
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <InstrumentButton channel={channel} inst={inst} kinds={["perp", "future"]} />
        <Divider />
        <ResolutionPicker
          value={res}
          favorites={favorites}
          onChange={(r) => updateParams({ resolution: r })}
          onFavorites={(f) => updateParams({ favorites: f })}
        />
        <Divider />
        <ChartTypeMenu value={chartType} onChange={(t) => updateParams({ chartType: t })} />
        <button
          type="button"
          onClick={() => setIndOpen(true)}
          title="Indicators"
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-muted hover:bg-white/6 hover:text-text phone:h-10 phone:text-[13px]"
        >
          <Sigma size={14} />
          Indicators
          {activeChips.length > 0 && <span className="num rounded bg-white/8 px-1 text-[10px] text-text">{activeChips.length}</span>}
        </button>
        <IconBtn title="Compare symbol" onClick={openCompare}>
          <Layers size={14} />
        </IconBtn>
        {compare.map((c) => (
          <span key={c.id} className="flex h-6 items-center gap-1 rounded-md bg-white/5 pl-1.5 pr-0.5 text-[11px] text-muted">
            <span className="size-2 rounded-full" style={{ background: c.color }} />
            {allInstruments[c.id]?.base ?? c.id}
            <button
              type="button"
              aria-label="Remove compare"
              onClick={() => updateParams({ compare: compare.filter((x) => x.id !== c.id) })}
              className="hover:text-text"
            >
              <X size={11} />
            </button>
          </span>
        ))}
        {phone && (
          <IconBtn title={drawing ? "Hide drawing tools" : "Drawing tools"} active={drawing} onClick={() => setDrawing(!drawing)}>
            <PencilRuler size={15} />
          </IconBtn>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {status && <span className="pr-2 text-[11px] text-faint">{status}</span>}
          <div className="flex items-center rounded-md">
            {(["log", "percent"] as const).map((s) => (
              <button
                key={s}
                type="button"
                title={s === "log" ? "Logarithmic scale" : "Percent scale"}
                onClick={() => updateParams({ scale: scale === s ? "normal" : s })}
                className={cx("h-6 rounded-md px-1.5 text-[11px]", scale === s ? "bg-terra-soft text-terra" : "text-muted hover:text-text")}
              >
                {s === "log" ? "log" : "%"}
              </button>
            ))}
          </div>
          <IconBtn title="Create alert (A)" onClick={() => openAlertForm(instrumentId)}>
            <BellPlus size={14} />
          </IconBtn>
          <IconBtn title="Paper trade" active={trading} onClick={() => (trading ? closeDock("bottom") : openPaper(instrumentId, channel))}>
            <ArrowLeftRight size={14} />
          </IconBtn>
          <IconBtn title="Export PNG" onClick={screenshot}>
            <Camera size={14} />
          </IconBtn>
          <IconBtn title="Chart settings" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={14} />
          </IconBtn>
        </div>
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        {dm && (!phone || drawing) && (
          <DrawingToolbar
            dm={dm}
            lastByGroup={params.tools ?? {}}
            onLastByGroup={(g, t) => updateParams({ tools: { ...(params.tools ?? {}), [g]: t } })}
          />
        )}
        <div className="@container relative min-w-0 flex-1 overflow-hidden">
          <div ref={el} className="absolute inset-0" />
          {filling && (
            <div className="pointer-events-none absolute inset-0">
              <LogoLoader size={56} label="Loading candles" />
            </div>
          )}
          {chart && inst && <ChartTrading key={inst.id} chart={chart} inst={inst} channel={channel} busy={drawingBusy} />}
          {dm && <DrawingStyleBar dm={dm} />}
        </div>
      </div>

      <IndicatorDialog
        open={indOpen}
        onClose={() => setIndOpen(false)}
        active={indicators}
        onAdd={addIndicator}
        onRemove={removeIndicator}
        onToggle={toggleIndicator}
        onEdit={openEdit}
      />
      <IndicatorSettings
        key={editUid ?? "none"}
        ind={editing}
        lines={editLines}
        onClose={() => setEditUid(null)}
        onApply={(patch) => editing && patchIndicator(editing.uid, patch)}
      />
      <ChartSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        value={settings}
        onChange={(s) => updateParams({ settings: { ...params.settings, ...s } })}
        onReset={() => updateParams({ settings: undefined })}
      />
    </div>
  );
}
