"use client";

import dynamic from "next/dynamic";
import { Splash } from "./Splash";

// The terminal is canvas/WebSocket heavy and entirely client-side.
const Terminal = dynamic(() => import("./Terminal").then((m) => m.Terminal), { ssr: false });

export function TerminalLoader() {
  return (
    <>
      <Terminal />
      <Splash />
    </>
  );
}
