"use client";

import { useEffect, useState } from "react";
import { liveStats } from "@/data/live/hub";
import { useWorkspace } from "@/core/workspace";

export function StatusBar() {
  const count = useWorkspace((s) => Object.keys(s.instruments).length);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const sockets = liveStats().filter((s) => s.topics > 0);
  const connected = sockets.filter((s) => s.status === "open").length;
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-line bg-bg px-3 text-[11px] text-faint">
      <span className="flex items-center gap-1.5">
        <span className={`size-1.5 rounded-full ${!sockets.length ? "bg-faint" : connected === sockets.length ? "bg-up" : "bg-amber"}`} />
        {sockets.length ? `${connected}/${sockets.length} feeds connected` : "No active market sockets"}
      </span>
      <span className="num">{count.toLocaleString()} futures & perps</span>
      <span>Data via Siebly SDKs · Deribit</span>
      <span className="num ml-auto">{now.toISOString().slice(11, 19)} UTC</span>
    </footer>
  );
}
