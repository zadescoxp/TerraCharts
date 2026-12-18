"use client";

import dynamic from "next/dynamic";
import { LogoMark } from "./Logo";

// The terminal is canvas/WebSocket heavy and entirely client-side.
const Terminal = dynamic(() => import("./Terminal").then((m) => m.Terminal), {
  ssr: false,
  loading: () => (
    <div role="status" aria-label="Loading TerraCharts" className="flex h-full items-center justify-center">
      <LogoMark size={52} className="logo-rise" />
    </div>
  ),
});

export function TerminalLoader() {
  return <Terminal />;
}
