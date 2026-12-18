"use client";

import { useEffect } from "react";
import { loadInstruments } from "@/data/instruments";
import { LiveWindow } from "./LiveWindow";
import { clamp, ease, mix, scene, type Pose } from "./scene";

/**
 * Three loose windows at the bottom of the first screen. Scrolling throws them
 * up, and they lock together into the terminal.
 */
interface Start {
  /** Centre on the screen, as fractions of it. */
  x: number;
  y: number;
  scale: number;
  rot: number;
  /** Which part of the scroll moves it. */
  from: number;
  to: number;
}

const throwFrom = (wide: Start, phone: Start) => (slot: DOMRect, vw: number, vh: number): Pose => {
  const s = vw < 768 ? phone : wide;
  const t = clamp((scene.open - s.from) / (s.to - s.from)), k = ease(t);
  // Exactly at rest, so the browser draws the text sharp.
  if (t === 1) return { x: 0, y: 0, scale: 1, rot: 0, glow: 0.9 };
  return {
    x: mix(s.x * vw - (slot.left + slot.width / 2), 0, k),
    // A little hop on the way.
    y: mix(s.y * vh - (slot.top + slot.height / 2), 0, k) - Math.sin(t * Math.PI) * vh * 0.05,
    scale: mix(s.scale, 1, k),
    // Swings past straight, then settles.
    rot: s.rot * (1 - k) * Math.cos(t * Math.PI * 1.4),
    glow: mix(1.1, 0.9, k),
  };
};

const chart = throwFrom(
  { x: 0.55, y: 1.0, scale: 0.6, rot: -5, from: 0, to: 0.82 },
  { x: 0.42, y: 1.12, scale: 0.78, rot: -6, from: 0, to: 0.85 },
);
const chain = throwFrom(
  { x: 0.16, y: 1.06, scale: 0.5, rot: 8, from: 0.1, to: 0.92 },
  { x: 0.2, y: 1.4, scale: 0.6, rot: 8, from: 0.1, to: 0.9 },
);
const watch = throwFrom(
  { x: 0.9, y: 1.16, scale: 0.66, rot: 10, from: 0.18, to: 1 },
  { x: 0.8, y: 1.22, scale: 0.62, rot: 9, from: 0.15, to: 1 },
);

export default function HeroTerminal() {
  useEffect(() => void loadInstruments().catch(() => {}), []);
  return (
    <div className="landing-terminal">
      <LiveWindow panel="chart" pose={chart} className="[grid-area:chart]" />
      <LiveWindow panel="options-chain" pose={chain} className="[grid-area:chain] max-md:hidden" />
      <LiveWindow panel="market-watch" pose={watch} className="[grid-area:watch]" />
    </div>
  );
}
