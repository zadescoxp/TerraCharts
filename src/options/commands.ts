"use client";

import type { LucideIcon } from "lucide-react";
import { Coins } from "lucide-react";
import { registerCommand } from "@/core/commands";
import { openPanel, useWorkspace } from "@/core/workspace";

/** ⌘K: "Options · <title>" opens the panel on the terra channel. */
export function registerOptionsCommand(panelId: string, title: string, icon: LucideIcon, keywords: string[] = []) {
  registerCommand({
    id: `options.open.${panelId}`,
    group: "Options",
    title: `Options · ${title}`,
    icon,
    keywords: ["options", ...keywords],
    run: () => openPanel(panelId),
  });
}

/** ⌘K: switch the options underlying of the terra channel. */
const UNDERLYING_COMMANDS = ["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "HYPE"];
let registered = false;
export function registerUnderlyingCommands() {
  if (registered) return;
  registered = true;
  for (const base of UNDERLYING_COMMANDS)
    registerCommand({
      id: `options.underlying.${base}`,
      group: "Options",
      title: `Options underlying → ${base}`,
      icon: Coins,
      keywords: ["options", "underlying", base.toLowerCase()],
      run: () => useWorkspace.getState().setOptionsUnderlying("terra", base),
    });
}
