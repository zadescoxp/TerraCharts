"use client";

import { useMemo } from "react";
import { COLORS } from "@/charting/palette";
import { useSettings } from "@/core/settings";
import type { Instrument } from "@/core/types";
import { liquidationPrice, type Order, type Position } from "./logic";
import { stateOf, useAllAlgos, useConfig, usePaper } from "./store";

interface Level {
  key: string;
  value: number;
  color: string;
  solid?: boolean;
  /** Name of the algo that holds the position. */
  by?: string;
}
export type PaperLevel = Level & ({ kind: "position" | "stop" | "target" | "liquidation"; p: Position } | { kind: "order"; o: Order });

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
    const out: PaperLevel[] = [];
    for (const p of Object.values(stateOf(paper).positions)) {
      if (p.instrumentId !== id) continue;
      const by = p.book ? (algos.find((a) => a.id === p.book)?.name ?? "Algo") : undefined;
      out.push({ key: `${p.id}:position`, kind: "position", p, by, value: p.entry, color: COLORS.terra, solid: true });
      if (p.sl !== undefined) out.push({ key: `${p.id}:stop`, kind: "stop", p, by, value: p.sl, color: down });
      if (p.tp !== undefined) out.push({ key: `${p.id}:target`, kind: "target", p, by, value: p.tp, color: up });
      const liq = liquidationPrice(p, maintenance);
      // Lines far away would only be in the way when the scale is dragged.
      if (liq !== undefined && Math.abs(liq / p.entry - 1) < 0.5) out.push({ key: `${p.id}:liquidation`, kind: "liquidation", p, by, value: liq, color: COLORS.muted });
    }
    for (const o of paper.orders)
      if (o.instrumentId === id && o.status === "open") out.push({ key: o.id, kind: "order", o, value: o.price, color: o.side > 0 ? up : down });
    return out;
  }, [id, paper, algos, maintenance, up, down]);
}
const NONE: PaperLevel[] = [];
