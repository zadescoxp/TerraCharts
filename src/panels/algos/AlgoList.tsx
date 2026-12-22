"use client";

import { useState } from "react";
import { Copy, Pause, Play, Trash2 } from "lucide-react";
import { useWorkspace } from "@/core/workspace";
import { VENUE_LABEL } from "@/data/logos";
import { ruleText, type Algo } from "@/paper/algos";
import { totalsOf } from "@/paper/logic";
import { closePosition, pauseAlgo, removeAlgo, resumeAlgo, useAllAlgos } from "@/paper/store";
import { amount, money, percent, plain, price } from "@/paper/text";
import { MarketLogo, useAccount, venueOf } from "@/paper/ui";
import { cx } from "../chart/ui";
import { dirClass } from "../market-watch/shared";
import { useWhen } from "../paper/Lists";

const btn = "flex size-7 items-center justify-center rounded-md text-faint hover:bg-white/8 hover:text-text phone:size-10";

export function AlgoList({ onNew, onCopy }: { onNew: () => void; onCopy: (a: Algo) => void }) {
  const algos = useAllAlgos().filter((a) => !a.deleted);
  const account = useAccount();
  if (!algos.length)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-[300px] text-[12px] leading-relaxed text-muted">An algo buys and sells for you by rules you set, such as “buy when RSI crosses above 30”.</p>
        <button onClick={onNew} className="btn-primary h-8 rounded-lg px-3.5 text-[13px] font-semibold">Build an algo</button>
      </div>
    );
  return (
    <div className="h-full overflow-y-auto">
      {algos.map((a) => <Card key={a.id} a={a} account={account} onCopy={() => onCopy(a)} />)}
      <button onClick={onNew} className="h-10 w-full text-[12px] text-muted hover:text-text">Build another algo</button>
    </div>
  );
}

function Card({ a, account, onCopy }: { a: Algo; account: ReturnType<typeof useAccount>; onCopy: () => void }) {
  const inst = useWorkspace((s) => s.instruments[a.instrumentId]);
  const when = useWhen();
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState("");
  const { state, positions, prices } = account;
  const t = totalsOf(state, a.id);
  const p = positions.find((x) => x.book === a.id);
  const now = p && prices[p.instrumentId];
  const open = p ? (now ? (now - p.entry) * p.qty * p.side : undefined) : 0;
  const total = open === undefined ? undefined : t.pnl + open;
  const on = a.status === "running";
  const opening = a.direction === "short" ? a.sell : a.buy;
  const closing = a.direction === "short" ? a.buy : a.sell;
  const rules = (list: typeof a.buy) => list.map(ruleText).join(" and ");

  return (
    <section aria-label={a.name} className="border-b border-line px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <MarketLogo id={a.instrumentId} label={a.label} size={24} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-semibold">{a.name}</h3>
          <p className="truncate text-[11px] text-muted">
            <span className={on ? "text-terra" : "text-faint"}>{on ? "Running" : "Paused"}</span> · {a.label} {VENUE_LABEL[venueOf(inst, a.instrumentId) as keyof typeof VENUE_LABEL]} · {a.resolution}
          </p>
        </div>
        <div className="text-right">
          <div className={cx("num text-[13px] font-medium", dirClass(total && Math.abs(total) >= 0.005 ? total : 0))}>{money(total, true)}</div>
          <div className="num text-[11px] text-faint">{t.closed ? `${t.closed} ${t.closed === 1 ? "trade" : "trades"}, ${percent(t.wins / t.closed, 0, false)} won` : "No closed trades"}</div>
        </div>
      </div>

      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px] text-muted">
        <dt className="text-faint">{a.direction === "short" ? "Sell" : "Buy"}</dt><dd>{rules(opening)}</dd>
        <dt className="text-faint">{a.direction === "both" ? "Sell" : "Close"}</dt>
        <dd>
          {[
            closing.length ? rules(closing) : "",
            a.stop ? `a ${plain(a.stop * 100, 2)}% stop loss` : "",
            a.target ? `a ${plain(a.target * 100, 2)}% take profit` : "",
          ].filter(Boolean).join(", or ")}
        </dd>
        <dt className="text-faint">Size</dt>
        <dd className="num">{a.size.unit === "usd" ? money(a.size.value) : `${percent(a.size.value, 0, false)} of the balance`} at {a.leverage}×</dd>
        {p && (
          <>
            <dt className="text-faint">Holds</dt>
            <dd className="num">
              <span className={p.side > 0 ? "text-up" : "text-down"}>{p.side > 0 ? "Long" : "Short"}</span> {amount(p.qty)} from {price(p.entry, inst?.pricePrecision)}, <span className={dirClass(open)}>{money(open, true)}</span>
            </dd>
          </>
        )}
      </dl>
      {a.note && <p className="mt-1.5 text-[11px] text-amber">{when(a.note.time)}: {a.note.text.toLowerCase()}.</p>}
      {problem && <p role="alert" className="mt-1.5 text-[12px] text-amber">{problem}</p>}

      {sure ? (
        <div className="mt-2 flex items-center gap-2 text-[12px]">
          <span className="flex-1 text-muted">{p ? "Close its position and delete it?" : "Delete this algo?"}</span>
          <button onClick={() => setSure(false)} className="h-7 rounded-md px-2 text-muted hover:text-text phone:h-10">Cancel</button>
          <button onClick={() => (setProblem(removeAlgo(a.id)), setSure(false))} className="h-7 rounded-md bg-down px-2.5 font-medium text-white phone:h-10">Delete</button>
        </div>
      ) : (
        <div className="mt-1.5 flex items-center gap-0.5">
          <span className="mr-auto text-[11px] text-faint">{on ? `Since ${when(a.startedAt)}` : p ? "Its stop and target still work" : ""}</span>
          {p && !on && <button onClick={() => setProblem(closePosition(p))} className="mr-1 h-7 rounded-md border border-line-strong px-2 text-[11px] text-muted hover:text-text phone:h-10">Close position</button>}
          <button className={btn} onClick={() => (on ? pauseAlgo(a.id) : void resumeAlgo(a.id))} aria-label={on ? `Pause ${a.name}` : `Run ${a.name}`} title={on ? "Pause" : "Run"}>{on ? <Pause size={14} /> : <Play size={14} />}</button>
          <button className={btn} onClick={onCopy} aria-label={`Copy ${a.name} to Build`} title="Copy to Build, to change it"><Copy size={14} /></button>
          <button className={btn} onClick={() => setSure(true)} aria-label={`Delete ${a.name}`} title="Delete"><Trash2 size={14} /></button>
        </div>
      )}
    </section>
  );
}
