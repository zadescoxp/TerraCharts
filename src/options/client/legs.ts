"use client";

import type { LinkChannel } from "@/core/workspace";
import { openPanel, useWorkspace } from "@/core/workspace";

/** One leg of a strategy, saved in the strategy panel's params. */
export interface StrategyLeg {
  /** Contract id; the strategy re-reads live quotes for it. */
  instrumentId: string;
  venue: string;
  base: string;
  expiry: number;
  strike: number;
  optionType: "call" | "put";
  /** +qty long, −qty short (in coin units). */
  qty: number;
  /** Entry price per unit in USD (mark when added; editable). */
  entry: number;
  /** IV at entry (decimal), used if the contract is no longer quoted. */
  iv: number;
}

/** Update the docked panel directly so a hidden tab can receive a leg too. */
export function sendLeg(channel: LinkChannel, leg: StrategyLeg) {
  const target = useWorkspace.getState().api?.panels.find(
    (p) => p.params?.panelType === "options-strategy" && (p.params.channel ?? "terra") === channel,
  );
  if (!target) return openPanel("options-strategy", { channel, legs: [leg] });
  const params = target.params ?? {};
  target.api.updateParameters({ ...params, legs: [...(params.legs ?? []), leg] });
  target.api.setActive();
}
