"use client";

import { useMemo, useState } from "react";
import { Download, Pencil, X } from "lucide-react";
import { useSettings, zoneOf } from "@/core/settings";
import { useDocks } from "@/core/docks";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { VENUE_LABEL } from "@/data/logos";
import { levelsProblem, liquidationPrice, openPnl, rowsOf, totalsOf, WHY, type Order, type Position, type State } from "@/paper/logic";
import { cancelOrder, closePosition, dropPosition, setLevels, useConfig, type Paper } from "@/paper/store";
import { amount, axisMoney, money, percent, price as fmt, typed } from "@/paper/text";
import { MarketLogo, Num, useBookName, venueOf } from "@/paper/ui";
import { Modal, cx } from "../chart/ui";
import { SeriesChart, dirClass } from "../market-watch/shared";

/** Brings a market up on the charts this panel is linked to. */
const show = (id: string) => useWorkspace.getState().setChannelInstrument((useDocks.getState().bottom.params.channel as LinkChannel | undefined) ?? "terra", id);

export function useWhen() {
  const zone = useSettings((s) => s.timezone);
  return (ms: number) => new Date(ms).toLocaleString("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zoneOf(zone) });
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1 p-6 text-center text-[12px] text-faint">
      <span className="text-muted">{title}</span>
      {children && <span className="max-w-[320px] leading-relaxed">{children}</span>}
    </div>
  );
}

export const TH = ({ children, right, className }: { children?: React.ReactNode; right?: boolean; className?: string }) => (
  <th className={cx("whitespace-nowrap px-2 py-1.5 font-medium", right ? "text-right" : "text-left", className)}>{children}</th>
);
const HEAD = "sticky top-0 z-10 bg-surface text-[11px] text-faint";
const ROW = "border-b border-line/60 hover:bg-white/3";
/** Columns that only fit in a wide window. */
const MID = "hidden @2xl:table-cell";
const BIG = "hidden @4xl:table-cell";
const mini = "h-6 whitespace-nowrap rounded-md border border-line-strong px-2 text-[11px] text-muted hover:text-text phone:h-9 phone:px-3";

function Market({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  const inst = useWorkspace((s) => s.instruments[id]);
  return (
    <button onClick={() => show(id)} title="Show on chart" className="flex items-center gap-2 text-left">
      <MarketLogo id={id} label={label} size={20} />
      <span className="min-w-0">
        <span className="block whitespace-nowrap text-[12px] font-medium">
          {label} <span className="font-normal text-faint">{VENUE_LABEL[venueOf(inst, id) as keyof typeof VENUE_LABEL]}</span>
        </span>
        <span className="num block text-[11px] text-muted">{children}</span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- positions

export function Positions({ positions, prices }: { positions: Position[]; prices: Record<string, number | undefined> }) {
  const cfg = useConfig();
  const instruments = useWorkspace((s) => s.instruments);
  const bookName = useBookName();
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const edited = positions.find((p) => p.id === editing);
  if (!positions.length) return <Empty title="No open positions">Trades you make, and the ones your algos make, show up here.</Empty>;
  return (
    <>
      {problem && <p role="alert" className="px-3 py-1.5 text-[12px] text-amber">{problem}</p>}
      <table className="w-full border-collapse">
        <thead className={HEAD}>
          <tr className="border-b border-line">
            <TH>Market</TH><TH right className={MID}>Value</TH><TH right className={MID}>Entry</TH><TH right className={MID}>Price</TH>
            <TH right className={BIG}>Liquidation</TH><TH right className={BIG}>Stop / target</TH><TH right>P&L</TH><TH />
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const inst = instruments[p.instrumentId];
            const now = prices[p.instrumentId];
            const pnl = now ? openPnl(p, now) : undefined;
            const digits = inst?.pricePrecision;
            const gone = !inst && Object.values(instruments).some((i) => i.venue === venueOf(undefined, p.instrumentId));
            return (
              <tr key={p.id} className={ROW}>
                <td className="px-2 py-1.5">
                  <Market id={p.instrumentId} label={p.label}>
                    <span className={p.side > 0 ? "text-up" : "text-down"}>{p.side > 0 ? "Long" : "Short"}</span> {amount(p.qty)} · {Number(((p.qty * p.entry) / p.margin).toFixed(1))}×
                    {p.book && <span className="text-faint"> · {bookName(p.book)}</span>}
                    <span className="block text-faint @2xl:hidden">from {fmt(p.entry, digits)}</span>
                  </Market>
                </td>
                <td className={cx("num px-2 text-right", MID)}>{money(now ? now * p.qty : undefined)}</td>
                <td className={cx("num px-2 text-right", MID)}>{fmt(p.entry, digits)}</td>
                <td className={cx("num px-2 text-right", MID)}>{fmt(now, digits)}</td>
                <td className={cx("num px-2 text-right text-muted", BIG)}>{fmt(liquidationPrice(p, cfg.maintenance), digits)}</td>
                <td className={cx("num whitespace-nowrap px-2 text-right text-muted", BIG)}>{fmt(p.sl, digits)} / {fmt(p.tp, digits)}</td>
                <td className={cx("num whitespace-nowrap px-2 text-right", dirClass(pnl))} title="Before the fee to close">
                  {money(pnl, true)}
                  <span className="block text-[11px]">{percent(pnl === undefined ? undefined : pnl / p.margin)}</span>
                </td>
                <td className="px-2">
                  <div className="flex justify-end gap-1">
                    {!p.book && !gone && (
                      <button className={mini} aria-label={`Stop and target for ${p.label}`} title="Stop loss and take profit" onClick={() => setEditing(p.id)}><Pencil size={12} /></button>
                    )}
                    {gone
                      ? <button className={mini} title="This market is no longer listed, so there is no price to close at. The position is dropped at its entry price." onClick={() => dropPosition(p)}>Drop</button>
                      : <button className={mini} aria-label={`Close ${p.label}`} onClick={() => setProblem(closePosition(p))}>Close</button>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {edited && <LevelsForm key={edited.id} p={edited} now={prices[edited.instrumentId]} precision={instruments[edited.instrumentId]?.pricePrecision} close={() => setEditing(null)} />}
    </>
  );
}

function LevelsForm({ p, now, precision, close }: { p: Position; now?: number; precision?: number; close: () => void }) {
  const [sl, setSl] = useState(p.sl === undefined ? "" : String(p.sl));
  const [tp, setTp] = useState(p.tp === undefined ? "" : String(p.tp));
  const stop = sl.trim() ? typed(sl) : undefined, target = tp.trim() ? typed(tp) : undefined;
  const problem = levelsProblem(p.side, now ?? p.entry, stop, target);
  const result = (v: number | undefined) => (v && !problem ? `Closes with ${money(openPnl(p, v), true)}` : "");
  return (
    <Modal open onClose={close} title={`${p.label} stop and target`} width={380}>
      <form
        className="space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (problem) return;
          setLevels(p, stop, target);
          close();
        }}
      >
        <p className="num text-[12px] text-muted">
          {p.side > 0 ? "Long" : "Short"} from {fmt(p.entry, precision)}, now {fmt(now, precision)}
        </p>
        <div><Num label="Stop loss" value={sl} onChange={setSl} placeholder="None" /><p className="num mt-1 min-h-4 text-[11px] text-faint">{result(stop)}</p></div>
        <div><Num label="Take profit" value={tp} onChange={setTp} placeholder="None" /><p className="num mt-1 min-h-4 text-[11px] text-faint">{result(target)}</p></div>
        <p className="min-h-4 text-[12px] text-amber">{problem}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className="h-8 rounded-lg px-3 text-[13px] text-muted hover:text-text">Cancel</button>
          <button disabled={!!problem} className="btn-primary h-8 rounded-lg px-3.5 text-[13px] font-semibold disabled:opacity-40">Save</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- orders

export function Orders({ orders }: { orders: Order[] }) {
  const instruments = useWorkspace((s) => s.instruments);
  const when = useWhen();
  if (!orders.length) return <Empty title="No orders">Limit and stop orders wait here until the price reaches them.</Empty>;
  const list = [...orders].sort((a, b) => Number(b.status === "open") - Number(a.status === "open") || b.createdAt - a.createdAt);
  return (
    <table className="w-full border-collapse">
      <thead className={HEAD}>
        <tr className="border-b border-line"><TH>Order</TH><TH right>Price</TH><TH right className={MID}>Value</TH><TH right className={MID}>Placed</TH><TH right>Status</TH><TH /></tr>
      </thead>
      <tbody>
        {list.map((o) => {
          const digits = instruments[o.instrumentId]?.pricePrecision;
          return (
            <tr key={o.id} className={cx(ROW, o.status !== "open" && "text-muted")}>
              <td className="px-2 py-1.5">
                <Market id={o.instrumentId} label={o.label}>
                  <span className={o.side > 0 ? "text-up" : "text-down"}>{o.side > 0 ? "Buy" : "Sell"}</span> {amount(o.qty)} · {o.type === "limit" ? "limit" : "stop"}{o.reduce ? ", reduce only" : ` · ${o.leverage}×`}
                </Market>
              </td>
              <td className="num px-2 text-right">{fmt(o.price, digits)}</td>
              <td className={cx("num px-2 text-right", MID)}>{money(o.price * o.qty)}</td>
              <td className={cx("num whitespace-nowrap px-2 text-right text-muted", MID)}>{when(o.createdAt)}</td>
              <td className="px-2 text-right">{o.status === "open" ? "Waiting" : o.status === "filled" ? "Filled" : (o.note ?? "Cancelled")}</td>
              <td className="w-8 px-1">
                {o.status === "open" && (
                  <button onClick={() => cancelOrder(o.id)} aria-label={`Cancel ${o.label} order`} title="Cancel" className="flex size-6 items-center justify-center rounded-md text-faint hover:bg-white/8 hover:text-text phone:size-9">
                    <X size={13} />
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------- history

const PAGE = 100;

export function History({ paper }: { paper: Paper }) {
  const rows = useMemo(() => (paper.account ? rowsOf(paper.account, paper.ledger).reverse() : []), [paper]);
  const instruments = useWorkspace((s) => s.instruments);
  const bookName = useBookName();
  const when = useWhen();
  const [book, setBook] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const books = [...new Set(rows.map((r) => r.entry.book))];
  const list = book === "all" ? rows : rows.filter((r) => r.entry.book === book);
  if (!rows.length) return <Empty title="No transactions yet">Every trade, fee and funding payment is listed here.</Empty>;

  const save = () => {
    const cell = (v: string | number) => (typeof v === "string" && /[",\n]|^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""')}"` : v);
    const out = [["time", "market", "by", "what", "side", "quantity", "price", "slippage_per_unit", "fee", "profit", "balance"]];
    for (const { entry: e, qty, fee, pnl, cash } of [...list].reverse())
      out.push([
        new Date(e.time).toISOString(), e.instrumentId, bookName(e.book), e.kind === "funding" ? "Funding" : WHY[e.why],
        e.kind === "funding" ? "" : e.side > 0 ? "buy" : "sell", e.kind === "funding" ? "" : qty, e.kind === "funding" ? "" : e.price,
        e.kind === "funding" ? "" : Math.abs(e.price - e.ref), fee, pnl ?? "", cash,
      ].map(cell) as string[]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([out.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
    a.download = "paper-trades.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div className="flex h-8 items-center gap-2 px-2 phone:h-11">
        {books.length > 1 && (
          <select aria-label="Trades by" value={book} onChange={(e) => (setBook(e.target.value), setShown(PAGE))} className="h-6 max-w-44 rounded-md bg-raised px-1 text-[11px] outline-none phone:h-9 phone:text-[13px]">
            <option value="all">All trades</option>
            {books.map((b) => <option key={b} value={b}>{bookName(b)}</option>)}
          </select>
        )}
        <button onClick={save} className="ml-auto flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-white/5 hover:text-text phone:h-9">
          <Download size={12} /> Download
        </button>
      </div>
      <table className="w-full border-collapse">
        <thead className={HEAD}>
          <tr className="border-b border-line">
            <TH>Transaction</TH><TH right className={MID}>Size</TH><TH right className={MID}>Price</TH><TH right className={MID}>Fee</TH><TH right>P&L</TH><TH right className={BIG}>Balance</TH>
          </tr>
        </thead>
        <tbody>
          {list.slice(0, shown).map(({ entry: e, qty, fee, pnl, cash }) => {
            const digits = instruments[e.instrumentId]?.pricePrecision;
            const trade = e.kind === "fill";
            return (
              <tr key={e.id} className={ROW}>
                <td className="px-2 py-1.5">
                  <span className="block whitespace-nowrap">
                    {trade ? <><span className={e.side > 0 ? "text-up" : "text-down"}>{e.side > 0 ? "Buy" : "Sell"}</span> {e.label}</> : <>Funding {e.label}</>}
                    <span className="text-muted"> · {trade ? WHY[e.why] : percent(e.rate, 4)}</span>
                  </span>
                  <span className="num block text-[11px] text-faint">
                    {when(e.time)}{e.book && ` · ${bookName(e.book)}`}
                    {trade && <span className="block @2xl:hidden">{amount(qty)} at {fmt(e.price, digits)}, fee {money(fee)}</span>}
                  </span>
                </td>
                <td className={cx("num px-2 text-right", MID)}>{trade ? amount(qty) : ""}</td>
                <td className={cx("num px-2 text-right", MID)}>{trade ? fmt(e.price, digits) : ""}</td>
                <td className={cx("num px-2 text-right text-muted", MID)}>{trade ? money(fee) : ""}</td>
                <td className={cx("num px-2 text-right", dirClass(pnl))}>{pnl === undefined ? "" : money(pnl, true)}</td>
                <td className={cx("num px-2 text-right text-muted", BIG)}>{money(cash)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {list.length > shown && (
        <button onClick={() => setShown(shown + PAGE)} className="h-9 w-full text-[12px] text-muted hover:text-text">Show older</button>
      )}
    </>
  );
}

// ---------------------------------------------------------------- results

export function Figures({ items }: { items: [string, React.ReactNode, string?, string?][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 px-3 py-3 @md:grid-cols-3 @2xl:grid-cols-4">
      {items.map(([label, value, className, title]) => (
        <div key={label} title={title}>
          <dt className="text-[11px] text-faint">{label}</dt>
          <dd className={cx("num text-[13px] font-medium", className)}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Results({ paper, state }: { paper: Paper; state: State }) {
  const t = totalsOf(state);
  const balance = useMemo(() => {
    if (!paper.account) return [];
    const rows = rowsOf(paper.account, paper.ledger);
    return [{ time: paper.account.through || paper.account.startedAt, value: paper.account.base.cash }, ...rows.map((r) => ({ time: r.entry.time, value: r.cash }))];
  }, [paper]);
  if (balance.length < 2) return <Empty title="No results yet">Your balance, win rate and costs show up after the first trade.</Empty>;
  const losses = t.closed - t.wins;
  return (
    <>
      <div className="h-44 p-2">
        <SeriesChart series={[{ id: "balance", label: "Balance", color: "var(--color-terra)", data: balance }]} format={axisMoney} />
      </div>
      <Figures
        items={[
          ["Profit so far", money(t.pnl, true), dirClass(t.pnl), "Closed trades, fees and funding. Open positions are not included."],
          ["Closed trades", t.closed],
          ["Won", t.closed ? percent(t.wins / t.closed, 0, false) : "–"],
          ["Average win", t.wins ? money(t.gain / t.wins, true) : "–"],
          ["Average loss", losses ? money(-t.loss / losses, true) : "–"],
          ["Won for each $1 lost", t.loss ? money(t.gain / t.loss) : "–", undefined, "Also called the profit factor"],
          ["Fees paid", money(t.fees)],
          ["Lost to slippage", money(t.slippage), undefined, "Already part of the prices you traded at"],
          ["Funding", money(t.funding, true)],
          ["Traded", money(t.volume)],
        ]}
      />
    </>
  );
}

