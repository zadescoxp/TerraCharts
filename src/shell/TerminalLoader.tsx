"use client";

import dynamic from "next/dynamic";

// The terminal is canvas/WebSocket heavy and entirely client-side.
const Terminal = dynamic(() => import("./Terminal").then((m) => m.Terminal), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-muted">Loading terminal…</div>
  ),
});

export function TerminalLoader() {
  return <Terminal />;
}
