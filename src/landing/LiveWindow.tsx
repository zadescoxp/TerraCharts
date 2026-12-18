"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import "@/panels";
import { getPanel } from "@/core/panels";
import { LogoLoader } from "@/shell/LogoLoader";
import { PanelBoundary } from "@/shell/PanelBoundary";
import { scene, type Pose } from "./scene";

/**
 * One real terminal window on the landing page: live data, nothing saved.
 * `pose` moves it as the page scrolls. It starts loading shortly before it is seen.
 */
export function LiveWindow({ panel, params: initial, pose, playable = false, className = "" }: {
  panel: string;
  params?: Record<string, unknown>;
  pose: (slot: DOMRect, vw: number, vh: number) => Pose;
  /** Visitors can use it. Scrolling still moves the page. */
  playable?: boolean;
  className?: string;
}) {
  const def = getPanel(panel)!;
  const slot = useRef<HTMLDivElement>(null);
  const win = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [title, setTitle] = useState(def.title);
  const [params, setParams] = useState<Record<string, unknown>>(() => ({ ...def.defaultParams, ...initial }));
  const updateParams = useCallback((patch: Record<string, unknown>) => setParams((p) => ({ ...p, ...patch })), []);

  useEffect(() => {
    const body = { slot: slot.current!, win: win.current!, pose };
    scene.bodies.add(body);
    return () => void scene.bodies.delete(body);
  }, [pose]);

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      setNear(true);
      seen.disconnect();
    }, { rootMargin: "70% 0px" });
    seen.observe(slot.current!);
    return () => seen.disconnect();
  }, []);

  // Charts and tables would otherwise swallow the wheel and stop the page.
  useEffect(() => {
    const el = win.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      e.stopPropagation();
      window.scrollBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : 1));
    };
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  const Panel = def.component;
  const Icon = def.icon;
  return (
    <div ref={slot} className={`min-h-0 min-w-0 ${className}`}>
      <div ref={win} inert={!playable} role="group" aria-label={`${title}, live`} className="landing-window">
        <div className="flex h-9 shrink-0 items-center border-b border-line px-1.5">
          <span className="flex h-6.5 items-center gap-1.5 rounded-[7px] bg-terra-soft px-2.5 text-[12px] font-medium">
            <Icon size={13} className="text-terra" /> {title}
          </span>
        </div>
        <div className={`min-h-0 flex-1 overflow-hidden bg-surface ${playable ? "landing-play" : ""}`}>
          {near ? (
            <PanelBoundary title={def.title}>
              <Suspense fallback={<LogoLoader />}>
                <Panel panelId={`landing-${panel}`} params={params} updateParams={updateParams} setTitle={setTitle} />
              </Suspense>
            </PanelBoundary>
          ) : (
            <LogoLoader />
          )}
        </div>
      </div>
    </div>
  );
}
