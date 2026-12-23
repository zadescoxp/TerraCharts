"use client";

import { useState } from "react";
import type { Instrument } from "@/core/types";
import { keyOf, freeCash, levelsProblem, liquidationPrice, maxValue, NO_CASH, roundQty, trade, type Side } from "@/paper/logic";
import { getPaper, NO_PRICE, placeOrder, stateOf, tradable, useConfig, usePaper } from "@/paper/store";
import { amount, money, percent, plain, price as fmt, typed } from "@/paper/text";
import { Choice, Num } from "@/paper/ui";
import { Slider } from "@/shell/Slider";
import { cx } from "../chart/ui";

export interface TicketParams {
  side?: "buy" | "sell";
  type?: "market" | "limit" | "stop";
  unit?: "usd" | "coin";
  leverage?: number;
}

const SHARES = [0.25, 0.5, 0.75, 1];

/** The order form. Its preview uses the same rules as the trade itself. */
export function Ticket({ inst, last, params, updateParams }: {
  inst: Instrument | undefined;
  last: number | undefined;
  params: TicketParams;
  updateParams: (p: Partial<TicketParams>) => void;
}) {
  const cfg = useConfig();
  const state = stateOf(usePaper());
  const { side = "buy", type = "market", unit = "usd" } = params;
  const leverage = params.leverage ?? cfg.leverage;
  const [size, setSize] = useState("");
  const [at, setAt] = useState("");
  const [reduce, setReduce] = useState(false);
  const [exits, setExits] = useState(false);
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const dir: Side = side === "buy" ? 1 : -1;
  const precision = inst?.pricePrecision;
  const position = inst && state.positions[keyOf("", inst.id)];
  const canReduce = !!position && position.side !== dir;
  const closing = reduce && canReduce;
  const level = type === "market" ? last : typed(at);
  const step = inst?.linear ? inst.stepSize : 0;
  const entered = typed(size);
  const qty = level && level > 0 ? roundQty(unit === "coin" ? entered : entered / level, step) : 0;
  const stop = exits && !closing && sl ? typed(sl) : undefined;
  const target = exits && !closing && tp ? typed(tp) : undefined;

  /** A limit order that has to wait trades at its own price, without slippage. */
  const rests = type === "limit" && !!level && !!last && (last - level) * dir > 0;
  const preview = inst && level && last && qty
    ? trade(state, {
        id: "preview", time: 0, book: "", instrumentId: inst.id, label: inst.label, side: dir, qty, leverage, why: "market", reduce: closing,
        ref: type === "limit" && !rests ? last : level, maker: rests, limit: type === "limit" ? level : undefined,
      }, cfg)
    : null;
  const after = preview && inst ? preview.state.positions[keyOf("", inst.id)] : undefined;
  const liq = after && liquidationPrice(after, cfg.maintenance);

  const problem =
    !inst ? "Choose a market."
    : !tradable(inst) ? "This market is not priced in dollars."
    : last === undefined ? "Waiting for a price."
    : at && type !== "market" && !(typed(at) > 0) ? "Enter a price above zero."
    : !size || (type !== "market" && !at) ? ""
    : !(entered > 0) ? "Enter a size above zero."
    : !qty ? `The smallest size here is ${amount(step)} ${inst.base}.`
    : !preview ? `${NO_CASH}.`
    : stop !== undefined || target !== undefined ? levelsProblem(dir, level!, stop, target)
    : "";
  const ready = !!inst && !!preview && !problem;

  const change = <A,>(set: (v: A) => void) => (v: A) => {
    set(v);
    setError("");
    setDone("");
  };
  const share = (part: number) => {
    if (!inst || !level) return;
    const most = closing ? position!.qty * level : maxValue(freeCash(state), leverage, rests ? { ...cfg, slippage: 0 } : cfg);
    const q = roundQty((most * part) / level, step);
    change(setSize)(unit === "coin" ? plain(q) : plain(Math.floor(q * level * 100) / 100, 2));
    // Dollars rounded down could lose the last coin step when closing in full.
    if (closing && part === 1 && unit === "usd") setSize(plain(Math.ceil(position!.qty * level * 100) / 100, 2));
  };
  const submit = () => {
    if (!ready) return;
    const before = getPaper().ledger.length;
    const wrong = placeOrder({ inst, side: dir, type, qty, price: type === "market" ? undefined : typed(at), leverage, reduce: closing, sl: stop, tp: target });
    if (wrong) return setError(wrong);
    setSize("");
    setSl("");
    setTp("");
    setDone(getPaper().ledger.length > before ? `${side === "buy" ? "Bought" : "Sold"} ${amount(qty)} ${inst.base}.` : "Order placed. It waits for its price.");
  };

  const row = (label: string, value: string, title?: string) => (
    <div className="flex justify-between gap-3" title={title}>
      <span className="text-faint">{label}</span>
      <span className="num">{value}</span>
    </div>
  );

  // Two columns where there is room, as in the dock. In one column the halves are `contents`, so the button can stick to the whole form.
  return (
    <div className="@container">
    <form className="mx-auto flex max-w-[420px] flex-col gap-x-6 gap-y-3 px-3 pt-3 @md:grid @md:max-w-none @md:grid-cols-2" onSubmit={(e) => (e.preventDefault(), submit())} aria-label="Paper order">
      <div className="contents @md:flex @md:flex-col @md:gap-3 @md:pb-3">
      <div className="flex gap-2 *:flex-1 @md:flex-col @md:gap-3 @md:*:flex-none">
      <Choice
        label="Side"
        value={side}
        options={[["buy", "Buy"], ["sell", "Sell"]]}
        tones={{ buy: "bg-up-soft font-medium text-up", sell: "bg-down-soft font-medium text-down" }}
        onChange={(v) => (updateParams({ side: v }), change(setReduce)(false))}
      />
      <Choice label="Order type" value={type} options={[["market", "Market"], ["limit", "Limit"], ["stop", "Stop"]]} onChange={(v) => (updateParams({ type: v }), change(setAt)(v !== "market" && !at && last ? plain(last, precision ?? 2) : at))} />
      </div>

      {type !== "market" && (
        <Num label={type === "limit" ? "Limit price" : "Trigger price"} value={at} onChange={change(setAt)} unit="$" placeholder={last ? plain(last, precision ?? 2) : ""} />
      )}
      <div>
        <Num
          label="Size"
          value={size}
          onChange={change(setSize)}
          placeholder={unit === "usd" ? "1000" : "0.01"}
          unit={
            <button
              type="button"
              title="Switch between dollars and coins"
              onClick={() => {
                updateParams({ unit: unit === "usd" ? "coin" : "usd" });
                if (entered > 0 && level) setSize(unit === "usd" ? plain(roundQty(entered / level, step)) : plain(entered * level, 2));
              }}
              className="max-w-16 truncate rounded px-1 text-muted hover:text-text"
            >
              {unit === "usd" ? "USD" : (inst?.base ?? "Coin")}
            </button>
          }
        />
        <div className="mt-1.5 flex gap-1.5">
          {SHARES.map((p) => (
            <button key={p} type="button" onClick={() => share(p)} disabled={!level} className="num h-6 flex-1 rounded-md bg-white/5 text-[11px] text-muted hover:bg-white/10 hover:text-text disabled:opacity-40 phone:h-9">
              {p === 1 ? "Max" : `${p * 100}%`}
            </button>
          ))}
        </div>
      </div>

      {canReduce && (
        <label className="flex items-center gap-2 text-[12px] text-muted">
          <input type="checkbox" checked={reduce} onChange={(e) => change(setReduce)(e.target.checked)} className="size-4 accent-[var(--color-terra)]" />
          Only reduce my {position!.side > 0 ? "long" : "short"}
        </label>
      )}
      </div>
      <div className="contents @md:flex @md:flex-col @md:gap-3">
      {!closing && (
        <>
          <Slider label="Leverage" className="w-full min-w-0" value={leverage} min={1} max={100} origin={1} format={(v) => `${v}×`} onChange={(v) => (updateParams({ leverage: v }), setError(""))} />
          <label className="flex items-center gap-2 text-[12px] text-muted">
            <input type="checkbox" checked={exits} onChange={(e) => change(setExits)(e.target.checked)} className="size-4 accent-[var(--color-terra)]" />
            Stop loss and take profit
          </label>
          {exits && (
            <div className="flex gap-2">
              <Num className="flex-1" label="Stop loss" value={sl} onChange={change(setSl)} placeholder={level ? plain(level * (1 - dir * 0.02), precision ?? 2) : ""} />
              <Num className="flex-1" label="Take profit" value={tp} onChange={change(setTp)} placeholder={level ? plain(level * (1 + dir * 0.04), precision ?? 2) : ""} />
            </div>
          )}
        </>
      )}

      <div className="space-y-1 border-t border-line pt-2.5 text-[12px]">
        {row("Expected price", preview ? fmt(preview.fill.price, precision) : "–", rests ? "A waiting limit order trades at its own price" : `The ${type === "stop" ? "trigger" : "last"} price and ${percent(cfg.slippage, 2, false)} slippage`)}
        {row("Fee", preview ? money(preview.fill.fee) : "–", rests ? `Maker fee, ${percent(cfg.makerFee, 3, false)}` : `Taker fee, ${percent(cfg.takerFee, 3, false)}`)}
        {!closing && row("Margin", preview ? money((preview.fill.price * qty) / leverage) : "–")}
        {!closing && row("Liquidation", !preview ? "–" : liq ? fmt(liq, precision) : "None", "Where the margin of this position runs out")}
      </div>

      {/* Stays in view when the window is short. */}
      <div className="sticky bottom-0 mt-auto bg-surface pb-3">
      <p role="status" className={cx("min-h-4 py-1.5 text-[12px]", error || problem ? "text-amber" : "text-muted")}>{error || problem || done}</p>
      <button disabled={!ready} title={last === undefined ? NO_PRICE : undefined} className="btn-primary h-9 w-full truncate rounded-lg px-2 text-[13px] font-semibold disabled:opacity-40 phone:h-11">
        {closing ? "Close" : side === "buy" ? "Buy" : "Sell"} {qty ? `${amount(closing ? Math.min(qty, position!.qty) : qty)} ` : ""}{inst?.base}
      </button>
      </div>
      </div>
    </form>
    </div>
  );
}
