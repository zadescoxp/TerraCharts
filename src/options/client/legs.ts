"use client";

import type { LinkChannel } from "@/core/workspace";
import { openPanel } from "@/core/workspace";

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

const EVT = "terra:option-leg";

/**
 * Send a leg to the strategy builder on the same link channel. If none is
 * open, opens one with the leg.
 */
export function sendLeg(channel: LinkChannel, leg: StrategyLeg) {
  const detail = { channel, leg, handled: false };
  window.dispatchEvent(new CustomEvent(EVT, { detail }));
  if (!detail.handled) openPanel("options-strategy", { channel, legs: [leg] });
}

export function onLeg(channel: LinkChannel, fn: (leg: StrategyLeg) => void) {
  const h = (e: Event) => {
    const d = (e as CustomEvent<{ channel: LinkChannel; leg: StrategyLeg; handled: boolean }>).detail;
    if (d.channel !== channel || d.handled) return;
    d.handled = true;
    fn(d.leg);
  };
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}
