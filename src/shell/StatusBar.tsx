"use client";

import { useEffect, useState } from "react";
import { useWorkspace } from "@/core/workspace";

export function StatusBar() {
  const count = useWorkspace((s) => Object.keys(s.instruments).length);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-bg px-3 text-[11px] text-faint">
      <span className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-up" /> Live
      </span>
      <span className="num">{count.toLocaleString()} futures & perps</span>
      <span>Data via Siebly SDKs · Deribit</span>
      <span className="num ml-auto">{now.toISOString().slice(11, 19)} UTC</span>
    </footer>
  );
}
