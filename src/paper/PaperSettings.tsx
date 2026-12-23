"use client";

import { useState } from "react";
import { useGuest, useEntitlements } from "@/core/entitlements";
import { closeSettings } from "@/core/settingsDialog";
import { Row, Switch, quiet } from "@/shell/SettingsDialog";
import { Slider } from "@/shell/Slider";
import { BOUNDS, clampTo, DEFAULT_CONFIG, DEFAULT_START, type Config } from "./logic";
import { setConfig, startAccount, useConfig, usePaper } from "./store";
import { money, plain, typed } from "./text";

const input = "num h-8 w-28 rounded-lg border border-line-strong bg-surface pl-2.5 pr-7 text-[13px] outline-none focus:border-terra phone:text-[16px]";

/** A percentage. Saved on Enter or when leaving the field, kept within its limits. */
function Rate({ k, label, hint }: { k: "takerFee" | "makerFee" | "slippage" | "maintenance"; label: string; hint: string }) {
  const value = useConfig()[k];
  const shown = plain(value * 100, 6);
  return (
    <Row label={label} hint={hint}>
      <span className="relative">
        <input
          key={shown}
          inputMode={k === "makerFee" ? "text" : "decimal"}
          aria-label={label}
          defaultValue={shown}
          onBlur={(e) => {
            const v = typed(e.target.value);
            const next = Number.isFinite(v) ? clampTo(v / 100, BOUNDS[k]) : value;
            e.target.value = plain(next * 100, 6);
            if (next !== value) setConfig({ [k]: next });
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={input}
        />
        <span className="absolute inset-y-0 right-2.5 flex items-center text-[12px] text-faint">%</span>
      </span>
    </Row>
  );
}

export function PaperSettings() {
  const guest = useGuest();
  const cfg = useConfig();
  const { account } = usePaper();
  const [start, setStart] = useState<string>();
  const [sure, setSure] = useState(false);
  const text = start ?? String(account?.start ?? DEFAULT_START);
  const amount = typed(text);
  const [lo, hi] = BOUNDS.start;
  const ok = amount >= lo && amount <= hi;
  const same = (Object.keys(DEFAULT_CONFIG) as (keyof Config)[]).every((k) => k === "updatedAt" || cfg[k] === DEFAULT_CONFIG[k]);

  if (guest)
    return (
      <div className="flex flex-col items-start gap-3 py-4">
        <p className="text-[13px] text-muted">Sign in to practise with paper trades and algos.</p>
        <button onClick={() => (closeSettings(), useEntitlements.getState().openPrompt("paper-trading"))} className="btn-primary h-8 rounded-lg px-3.5 text-[13px] font-semibold">Sign in</button>
      </div>
    );
  return (
    <>
      <p className="py-2 text-[12px] text-muted">Used by orders, algos and tests from now on. Trades already made keep their costs.</p>
      <Rate k="takerFee" label="Taker fee" hint="For market and stop orders. Use the rate of your own exchange." />
      <Rate k="makerFee" label="Maker fee" hint="For limit orders that wait for their price. Below zero is a rebate." />
      <Rate k="slippage" label="Slippage" hint="How much worse than the last price a market or stop order trades" />
      <Rate k="maintenance" label="Maintenance margin" hint="Margin left, as a share of the position, when it is liquidated" />
      <Row label="Leverage" hint="Suggested for new orders and algos">
        <Slider label="" className="w-28" value={cfg.leverage} min={1} max={100} origin={1} format={(v) => `${v}×`} onChange={(leverage) => setConfig({ leverage })} />
      </Row>
      <Row label="Funding" hint="Pay and receive the exchange's funding on perpetuals">
        <Switch on={cfg.funding} label="Funding" onChange={(funding) => setConfig({ funding })} />
      </Row>
      <Row label="Tell me about trades" hint="When an order, stop or algo trades. Sound and desktop notices follow the alert settings.">
        <Switch on={cfg.notify} label="Tell me about trades" onChange={(notify) => setConfig({ notify })} />
      </Row>
      <Row label="Trade on charts" hint="Buy and sell buttons on each chart, and a + to place an order at a price">
        <Switch on={cfg.onChart} label="Trade on charts" onChange={(onChart) => setConfig({ onChart })} />
      </Row>
      <Row label="Default costs">
        <button className={quiet} disabled={same} onClick={() => setConfig({ ...DEFAULT_CONFIG })}>Restore</button>
      </Row>
      <Row
        label={account ? "Start over" : "Starting balance"}
        hint={!ok ? `Enter an amount from ${money(lo)} to ${money(hi)}.` : sure ? "This deletes your paper trades and orders, and pauses your algos." : account ? "Clears all paper trades and sets a new balance" : "Pretend money to practise with"}
      >
        <span className="relative">
          <span className="absolute inset-y-0 left-2.5 flex items-center text-[12px] text-faint">$</span>
          <input aria-label="Starting balance" inputMode="decimal" value={text} onChange={(e) => (setStart(e.target.value), setSure(false))} className="num h-8 w-28 rounded-lg border border-line-strong bg-surface pl-6 pr-2 text-[13px] outline-none focus:border-terra phone:text-[16px]" />
        </span>
        {sure ? (
          <button className="h-8 rounded-lg bg-down px-3 text-[12px] font-medium text-white" onClick={() => (startAccount(amount), setSure(false), setStart(undefined))}>Start over</button>
        ) : (
          <button className={quiet} disabled={!ok} onClick={() => (account ? setSure(true) : startAccount(amount))}>{account ? "Reset…" : "Start"}</button>
        )}
      </Row>
    </>
  );
}
