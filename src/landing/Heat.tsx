"use client";

import { useEffect, useRef } from "react";
import { startHeat } from "./engine";

/** The thermal field behind the whole page. */
export function Heat() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => startHeat(canvas.current!), []);
  return <canvas ref={canvas} aria-hidden className="landing-heat" />;
}
