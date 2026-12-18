"use client";

import { useEffect, useRef, useState } from "react";
import { INTRO_ALWAYS_KEY } from "./introKey";
import { useWorkspace } from "@/core/workspace";
import { FOLDS, FRONTS, RIDGE, TIP, WORD } from "./brand";
import { MarkGlow, MarkPieces } from "./Logo";

/**
 * Opening reveal. It is in the page's first HTML and runs on CSS alone, while
 * the terminal loads underneath. On someone's first visit it plays to the end
 * and stays until the markets have loaded. After that it leaves as soon as the
 * terminal is up, or at once on a click or key. Motion lives in app/globals.css
 * under "opening reveal".
 */

const WORD_SCALE = 0.4;
const VISITED = "terra.visited";
/** Animations pause in some background tabs, and a venue may be slow. Never wait longer. */
const FIRST_LIMIT_MS = 9_000;

const delay = (ms: number, extra?: Record<string, string>) => ({ animationDelay: `${ms}ms`, ...extra }) as React.CSSProperties;

export function Splash() {
  const root = useRef<HTMLDivElement>(null);
  const full = useRef<boolean | null>(null);
  const ready = useWorkspace((s) => !!s.api);
  const markets = useWorkspace((s) => Object.keys(s.instruments).length > 0);
  const [wait, setWait] = useState(true);
  const [played, setPlayed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let alive = true;
    // Decided once: development mode runs this effect twice.
    if (full.current === null) {
      full.current = true;
      try {
        full.current = !localStorage.getItem(VISITED) || !!localStorage.getItem(INTRO_ALWAYS_KEY);
        localStorage.setItem(VISITED, "1");
      } catch {}
    }
    const first = full.current;
    const finish = () => alive && setPlayed(true);
    const running = first ? (root.current?.getAnimations({ subtree: true }) ?? []) : [];
    const finite = running.filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    void Promise.allSettled(finite.map((a) => a.finished)).then(finish);
    const limit = setTimeout(() => {
      finish();
      setWait(false);
    }, first ? FIRST_LIMIT_MS : 0);
    const skip = () => !full.current && setGone(true);
    window.addEventListener("pointerdown", skip, true);
    window.addEventListener("keydown", skip, true);
    return () => {
      alive = false;
      clearTimeout(limit);
      window.removeEventListener("pointerdown", skip, true);
      window.removeEventListener("keydown", skip, true);
    };
  }, []);

  useEffect(() => {
    if (!played || !ready || (wait && !markets)) return;
    const start = setTimeout(() => setLeaving(true));
    const end = setTimeout(() => setGone(true), 420);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
    };
  }, [played, ready, wait, markets]);

  if (gone) return null;
  return (
    <div ref={root} role="status" aria-label="Loading TerraCharts" className={`splash ${leaving ? "splash-leave" : ""}`}>
      <svg viewBox="-14 -24 364 148" className="splash-art" aria-hidden>
        <path d={FOLDS.join("") + FRONTS.join("")} pathLength={1} className="splash-wire" />
        <g className="splash-jolt">
          <MarkGlow className="splash-glow" delay={(i) => 1290 + i * 55} />
          <MarkPieces name="splash" step={130} start={140} />
        </g>

        <g className="splash-jolt splash-jolt-late">
          <g transform={`translate(116 5) scale(${WORD_SCALE})`}>
            {WORD.map(([d, x, y, w], i) => (
              <g key={i}>
                <path d={d} className="splash-letter" style={delay(680 + i * 48)} />
                <rect x={x} y={y} width={w} height={100} className="splash-slab" style={delay(580 + i * 48)} />
              </g>
            ))}
          </g>
        </g>

        {/* The price line climbs the ridge and breaks out at the top. */}
        <path d={RIDGE} pathLength={1} className="splash-sweep" />
        <g transform={`translate(${TIP[0]} ${TIP[1]})`}>
          <path d="M0 -18C1 -4 4 -1 18 0C4 1 1 4 0 18C-1 4 -4 1 -18 0C-4 -1 -1 -4 0 -18Z" className="splash-spark" />
        </g>
      </svg>
    </div>
  );
}
