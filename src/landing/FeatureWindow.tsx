"use client";

import { LiveWindow } from "./LiveWindow";
import { clamp, ease, type Pose } from "./scene";

/** Comes in from its own side, tipped over, and lands straight. */
const arrive = (side: 1 | -1) => (slot: DOMRect, vw: number, vh: number): Pose => {
  const t = clamp((vh * 1.05 - slot.top) / (vh * 0.8)), k = 1 - ease(t);
  return {
    x: side * k * Math.min(vw * 0.16, 240),
    y: k * 70,
    scale: 1 - k * 0.16,
    rot: side * k * 9 * Math.cos(t * Math.PI * 1.3),
    glow: 1.5,
  };
};
const POSE = { left: arrive(-1), right: arrive(1), full: arrive(1) };

export interface FeatureWindowProps {
  panel: string;
  params?: Record<string, unknown>;
  side: keyof typeof POSE;
}

export default function FeatureWindow({ panel, params, side }: FeatureWindowProps) {
  return <LiveWindow panel={panel} params={params} pose={POSE[side]} playable className="h-full w-full" />;
}
