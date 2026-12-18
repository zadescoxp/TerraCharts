"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { scene } from "./scene";
import type { FeatureWindowProps } from "./FeatureWindow";

// Live windows need the browser. The words and the heat come first.
const HeroTerminal = dynamic(() => import("./HeroTerminal"), { ssr: false });
const HotMarkets = dynamic(() => import("./HotMarkets"), { ssr: false });

/** The section the opening plays in. The page scrolls; what is inside stays put. */
export function HeroStage({ children }: { children: React.ReactNode }) {
  const track = useRef<HTMLElement>(null);
  useEffect(() => {
    scene.track = track.current;
    return () => {
      scene.track = null;
      scene.open = 0;
    };
  }, []);
  // The chart's single-letter shortcuts belong to the terminal, not to this page.
  useEffect(() => {
    const quiet = (e: KeyboardEvent) => {
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement).closest?.("input, select, textarea")) e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", quiet, true);
    return () => window.removeEventListener("keydown", quiet, true);
  }, []);
  return (
    <section ref={track} className="landing-hero">
      <div className="landing-pin">
        <HotMarkets />
        {children}
        <HeroTerminal />
      </div>
    </section>
  );
}

const LazyWindow = dynamic(() => import("./FeatureWindow"), { ssr: false });
export function FeatureWindow(props: FeatureWindowProps) {
  return <LazyWindow {...props} />;
}

/** Leaves room for the logo, which the heat field draws. */
export function ThermalMark() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scene.mark = ref.current;
    return () => { scene.mark = null; };
  }, []);
  return <div ref={ref} aria-hidden className="landing-mark" />;
}
