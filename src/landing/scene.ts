/**
 * What is warm on the landing page right now. React components register what
 * they draw; Heat.tsx reads it once per frame. Plain objects, no re-renders.
 */

/** A window's offset from its resting place. Scale and angle are about its centre. */
export interface Pose {
  x: number;
  y: number;
  scale: number;
  /** Degrees. */
  rot: number;
  /** How much heat leaks out around its edges, 0 to 1. */
  glow: number;
}

export interface Body {
  /** Never transformed, so its rectangle is the resting place. */
  slot: HTMLElement;
  /** The moving window inside it. */
  win: HTMLElement;
  pose: (slot: DOMRect, vw: number, vh: number) => Pose;
}

export interface Market {
  name: string;
  /** 24h change as a fraction. */
  change: number;
  box: HTMLElement;
}

export const scene = {
  bodies: new Set<Body>(),
  /** Text the heat stays cool behind, so it can be read. */
  cool: new Set<HTMLElement>(),
  markets: [] as Market[],
  wires: null as SVGPathElement | null,
  /** Where the glowing logo goes. */
  mark: null as HTMLElement | null,
  /** The tall section the opening scrolls through, and the headline over it. */
  track: null as HTMLElement | null,
  title: null as HTMLElement | null,
  /** 0 at the top of the page, 1 once the terminal is assembled. */
  open: 0,
};

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Starts and ends gently. */
export const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
