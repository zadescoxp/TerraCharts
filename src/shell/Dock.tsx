"use client";

import type { DockviewApi } from "dockview-react";
import { Suspense, useCallback, useEffect, useRef } from "react";
import { closeDock, resizeDock, updateDock, useDocks, type DockSide } from "@/core/docks";
import { useGuest } from "@/core/entitlements";
import { listPanels } from "@/core/panels";
import { usePhone } from "@/core/phone";
import { useWorkspace } from "@/core/workspace";
import { LogoLoader } from "./LogoLoader";
import { PanelBoundary } from "./PanelBoundary";

const SIZE = { bottom: { usual: 300, min: 170, most: 0.8 }, side: { usual: 380, min: 320, most: 0.6 } };
/** What the other windows keep when the bottom dock opens under a stacked chart. */
const OTHERS = 160;
const noTitle = () => {};

/** Runs once the windows have taken the size the dock leaves them. */
function afterResize(api: DockviewApi, run: () => void) {
  const had = api.height;
  let tries = 30;
  let frame = requestAnimationFrame(function check() {
    if (api.height !== had) run();
    else if (tries--) frame = requestAnimationFrame(check);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * The bottom dock takes its height from every window. Under a chart that shares
 * its column, that would leave the chart too small to trade on, so the chart
 * keeps its height and the others give way. Closing puts it back.
 */
function useChartHeight(active: boolean) {
  useEffect(() => {
    const api = useWorkspace.getState().api;
    if (!active || !api) return;
    const charts = api.panels.filter((p) => p.params?.panelType === "chart" && p.api.isVisible);
    const chart = charts.find((p) => p === api.activePanel) ?? charts[0];
    const before = chart?.api.height ?? 0;
    if (!before || before > api.height - 60) return;
    let done = false;
    const set = (height: number) => api.getPanel(chart.id)?.group.api.setSize({ height });
    const cancel = afterResize(api, () => {
      done = true;
      set(Math.min(before, api.height - OTHERS));
    });
    return () => {
      cancel();
      if (done) afterResize(api, () => set(before));
    };
  }, [active]);
}

/** A panel that stays beside the windows. Its size and content are kept on this device. */
export function Dock({ side }: { side: DockSide }) {
  const { open, size, params } = useDocks((s) => s[side]);
  const phone = usePhone();
  const guest = useGuest();
  const box = useRef<HTMLElement>(null);
  const def = listPanels().find((p) => p.dock === side);
  const shown = open && !!def && !guest && !(phone && side === "side");
  const bottom = side === "bottom";
  const update = useCallback((p: Record<string, unknown>) => updateDock(side, p), [side]);
  useChartHeight(shown && bottom && !phone);

  // Notices at the bottom of the screen move up to stay clear of it.
  useEffect(() => {
    if (!shown || !bottom) return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--dock-h", `${box.current?.offsetHeight ?? 0}px`));
    ro.observe(box.current!);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--dock-h");
    };
  }, [shown, bottom]);

  if (!shown) return null;
  const { usual, min, most } = SIZE[side];
  const now = () => (bottom ? box.current!.offsetHeight : box.current!.offsetWidth);
  const resize = (to: number) => {
    const area = box.current!.parentElement!;
    resizeDock(side, Math.round(Math.min(Math.max(to, min), (bottom ? area.clientHeight : area.clientWidth) * most)));
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const handle = e.currentTarget;
    const from = bottom ? e.clientY : e.clientX, had = now();
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => resize(had + from - (bottom ? ev.clientY : ev.clientX));
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", stop);
  };
  const limits = { [bottom ? "minHeight" : "minWidth"]: min, [bottom ? "maxHeight" : "maxWidth"]: `${most * 100}%` };
  const Content = def.component;

  return (
    <section ref={box} aria-label={def.title} className={`relative flex shrink-0 ${bottom ? "flex-col" : ""}`} style={{ [bottom ? "height" : "width"]: size ?? usual, ...limits }}>
      <div
        role="separator"
        tabIndex={0}
        aria-label={`Resize ${def.title.toLowerCase()}`}
        aria-orientation={bottom ? "horizontal" : "vertical"}
        aria-valuenow={size ?? usual}
        onPointerDown={drag}
        onDoubleClick={() => resizeDock(side, undefined)}
        onKeyDown={(e) => {
          const step = { [bottom ? "ArrowUp" : "ArrowLeft"]: 24, [bottom ? "ArrowDown" : "ArrowRight"]: -24 }[e.key];
          if (!step) return;
          e.preventDefault();
          resize(now() + step);
        }}
        className={`group z-20 flex shrink-0 touch-none items-center justify-center outline-none ${bottom ? "h-2 cursor-ns-resize phone:h-5 phone:border-t phone:border-line phone:bg-surface" : "w-2 cursor-ew-resize"}`}
      >
        <span className={`rounded-full bg-transparent transition-colors group-hover:bg-terra group-focus-visible:bg-terra phone:bg-white/20 ${bottom ? "h-0.5 w-10 phone:h-1" : "h-10 w-0.5"}`} />
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface phone:rounded-none phone:border-x-0 phone:border-b-0">
        <PanelBoundary title={def.title}>
          <Suspense fallback={<LogoLoader />}>
            <Content panelId={`dock-${side}`} params={{ ...def.defaultParams, ...params }} updateParams={update} setTitle={noTitle} dock={side} />
          </Suspense>
        </PanelBoundary>
      </div>
    </section>
  );
}
