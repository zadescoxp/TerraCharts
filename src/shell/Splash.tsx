"use client";

import { useEffect, useRef, useState } from "react";
import { useWorkspace } from "@/core/workspace";
import { MARK, WORD } from "./brand";
import { MarkGradient } from "./Logo";

/**
 * Opening reveal. It is in the page's first HTML and runs on CSS alone, while
 * the terminal loads underneath. It leaves when it has finished and the terminal
 * is up, repeats its price sweep if loading takes longer, and gives way at once
 * to a click or key. Motion lives in app/globals.css under "opening reveal".
 */

/** Slanted slices of the mark: [top, height, side it slides in from]. */
const SLICES = [[-4, 21, 1], [17, 12, -1], [29, 17, 1], [46, 12, -1], [58, 20, 1], [78, 26, -1]] as const;
const WORD_SCALE = 0.44;
const SEEN = "terra.splash.seen";

const delay = (ms: number, extra?: Record<string, string>) => ({ animationDelay: `${ms}ms`, ...extra }) as React.CSSProperties;

export function Splash() {
  const root = useRef<HTMLDivElement>(null);
  const seen = useRef<boolean | null>(null);
  const ready = useWorkspace((s) => !!s.api);
  const [played, setPlayed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let alive = true;
    const finish = () => alive && setPlayed(true);
    // Decided once: development mode runs this effect twice.
    if (seen.current === null) {
      seen.current = false;
      try {
        seen.current = sessionStorage.getItem(SEEN) === "1";
        sessionStorage.setItem(SEEN, "1");
      } catch {}
    }
    // Once per tab: a reload goes as soon as the terminal is up.
    const running = seen.current ? [] : (root.current?.getAnimations({ subtree: true }) ?? []);
    const finite = running.filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    void Promise.allSettled(finite.map((a) => a.finished)).then(finish);
    const limit = setTimeout(finish, 3_000); // animations pause in some background tabs
    const skip = () => setGone(true);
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
    if (!played || !ready) return;
    const start = setTimeout(() => setLeaving(true));
    const end = setTimeout(() => setGone(true), 420);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
    };
  }, [played, ready]);

  if (gone) return null;
  return (
    <div ref={root} role="status" aria-label="Loading TerraCharts" className={`splash ${leaving ? "splash-leave" : ""}`}>
      <svg viewBox="-30 -30 790 160" className="splash-art" aria-hidden>
        <MarkGradient id="tc-splash" />
        <defs>
          {SLICES.map(([y, h], i) => (
            <clipPath key={i} id={`tc-slice-${i}`}>
              <path d={`M-8 ${y}H112L108 ${y + h}H-12Z`} />
            </clipPath>
          ))}
        </defs>

        <path d={MARK} pathLength={1} className="splash-wire" />
        <g className="splash-jolt">
          {SLICES.map(([, , side], i) => (
            <g key={i} clipPath={`url(#tc-slice-${i})`} className="splash-slice" style={delay(120 + i * 55, { "--from": `${side * (46 + i * 9)}px` })}>
              <path d={MARK} className="splash-mark" strokeWidth="2.6" strokeLinejoin="round" />
            </g>
          ))}
          {/* Covers the hairline seams once every slice has landed. */}
          <g className="splash-letter" style={delay(700)}>
            <path d={MARK} className="splash-mark" strokeWidth="2.6" strokeLinejoin="round" />
          </g>
        </g>

        <g className="splash-jolt splash-jolt-late">
          <g transform={`translate(128 30) scale(${WORD_SCALE})`}>
            {WORD.map((d, i) => (
              <g key={i}>
                <path d={d} className="splash-letter" style={delay(620 + i * 48)} />
                <path d={`M${i * 122 + 22} 4h92l-24 94h-92z`} className="splash-slab" style={delay(520 + i * 48)} />
              </g>
            ))}
          </g>
        </g>

        {/* The price line runs through the mark and breaks out to the right. */}
        <path d="M-30 80L2 54L30 22L34 35L59 10L61 25L99 2L128 -16" pathLength={1} className="splash-sweep" />
        <path d="M99 -16C100 -2 103 1 117 2C103 3 100 6 99 20C98 6 95 3 81 2C95 1 98 -2 99 -16Z" className="splash-spark" />
      </svg>
    </div>
  );
}
