"use client";

import { useMemo } from "react";
import { COLORS } from "@/charting/palette";
import { useSettings } from "@/core/settings";
import type { Instrument } from "@/core/types";
import { liquidationPrice } from "./logic";
import { stateOf, useAllAlgos, useConfig, usePaper } from "./store";
import { amount } from "./text";

export interface PaperLevel {
  value: number;
  text: string;
  color: string;
  /** Where its label starts, so that labels of close levels do not cover each other. */
  x: number;
  solid?: boolean;
}

/** Lines a chart shows for paper positions and waiting orders in its market. */
export function usePaperLevels(inst: Instrument | undefined): PaperLevel[] {
  const paper = usePaper();
  const algos = useAllAlgos();
  const { maintenance } = useConfig();
  const up = useSettings((s) => s.upColor);
  const down = useSettings((s) => s.downColor);
  const id = inst?.id;
  return useMemo(() => {
    if (!id || !paper.account) return NONE;
    const out: Omit<PaperLevel, "x">[] = [];
    for (const p of Object.values(stateOf(paper).positions)) {
      if (p.instrumentId !== id) continue;
      const by = p.book ? ` · ${algos.find((a) => a.id === p.book)?.name ?? "algo"}` : "";
      out.push({ value: p.entry, text: `Paper ${p.side > 0 ? "long" : "short"} ${amount(p.qty)}${by}`, color: COLORS.terra, solid: true });
      if (p.sl !== undefined) out.push({ value: p.sl, text: `Stop loss${by}`, color: down });
      if (p.tp !== undefined) out.push({ value: p.tp, text: `Take profit${by}`, color: up });
      const liq = liquidationPrice(p, maintenance);
      // Lines far away would only be in the way when the scale is dragged.
      if (liq !== undefined && Math.abs(liq / p.entry - 1) < 0.5) out.push({ value: liq, text: `Liquidation${by}`, color: COLORS.muted });
    }
    for (const o of paper.orders)
      if (o.instrumentId === id && o.status === "open") out.push({ value: o.price, text: `${o.side > 0 ? "Buy" : "Sell"} ${o.type} ${amount(o.qty)}`, color: COLORS.muted });
    let x = 8;
    return out.map((l) => {
      const at = x;
      x += l.text.length * 6.5 + 20;
      if (x > 520) x = 8;
      return { ...l, x: at };
    });
  }, [id, paper, algos, maintenance, up, down]);
}
const NONE: PaperLevel[] = [];
