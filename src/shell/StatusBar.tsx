"use client";

import { useEffect, useState } from "react";
import { liveStats } from "@/data/live/hub";
import { useSettings, zoneLabel, zoneOf } from "@/core/settings";
import { useWorkspace } from "@/core/workspace";
import { VENUE_LABEL } from "@/data/logos";
import type { Venue } from "@/core/types";
import { DockButtons } from "@/paper/ui";

interface Health {
  ok: boolean;
  time: number;
  venues: { venue: Venue; at: number; ok: boolean }[];
}

const POLL_MS = 20_000;
/** Venue snapshots refresh about every 15 s while a window needs them. */
const STALE_MS = 60_000;

/** Server view of each exchange's price feed. `null` = the server cannot be reached. */
function useHealth() {
  const [health, setHealth] = useState<Health | null | undefined>();
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/health", { signal: AbortSignal.timeout(10_000) });
        const body = (await r.json()) as Health;
        if (alive) setHealth(body);
      } catch {
        if (alive) setHealth(null);
      }
    };
    const first = setTimeout(load, 4_000); // after the opening requests
    const timer = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    window.addEventListener("offline", load);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
      window.removeEventListener("offline", load);
    };
  }, []);
  return health;
}

export function StatusBar() {
  const count = useWorkspace((s) => Object.keys(s.instruments).length);
  const health = useHealth();
  const zone = useSettings((s) => s.timezone);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const sockets = liveStats().filter((s) => s.topics > 0);
  const down = sockets.filter((s) => s.status !== "open");
  const silent = sockets.filter((s) => s.silent);
  const delayed = health?.venues.filter((v) => !v.ok && health.time - v.at > STALE_MS) ?? [];
  const names = (ids: string[]) => [...new Set(ids)].map((v) => VENUE_LABEL[v as Venue] ?? v).join(", ");

  const [tone, text] =
    health === null
      ? ["bg-down", "Cannot reach the server. Prices may be out of date"]
      : health && !health.ok
        ? ["bg-down", "Saved data is unavailable"]
        : down.length
          ? ["bg-amber", `Reconnecting to ${names(down.map((s) => s.id.split("|")[0]))}`]
          : silent.length
            ? ["bg-amber", `No live updates from ${names(silent.map((s) => s.id.split("|")[0]))}`]
          : delayed.length
            ? ["bg-amber", `${names(delayed.map((v) => v.venue))} prices are delayed`]
            : sockets.length
              ? ["bg-up", "Prices live"]
              : ["bg-faint", "No live markets open"];

  return (
    <footer className={`${tone === "bg-up" || tone === "bg-faint" ? "phone:hidden" : ""} flex h-7 shrink-0 items-center gap-5 px-4 text-[11px] text-muted`}>
      <span role="status" className="flex items-center gap-1.5">
        <span className={`size-1.5 rounded-full ${tone}`} />
        {text}
      </span>
      <span className="num text-faint phone:hidden">{count.toLocaleString()} markets</span>
      <DockButtons />
      <span className="num text-faint phone:hidden">{now.toLocaleTimeString("en-GB", { timeZone: zoneOf(zone) })} {zone === "UTC" ? "UTC" : zone === "local" ? "local" : zoneLabel(zone)}</span>
    </footer>
  );
}
