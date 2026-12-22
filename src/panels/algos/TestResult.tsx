"use client";

import { useMemo } from "react";
import type { SeriesPoint } from "@/core/types";
import type { AlgoSetup, Backtest } from "@/paper/algos";
import { WHY } from "@/paper/logic";
import { axisMoney, money, percent, price } from "@/paper/text";
import { useInstrument } from "@/data/instruments";
import { LogoLoader } from "@/shell/LogoLoader";
import { cx } from "../chart/ui";
import { SeriesChart, dirClass } from "../market-watch/shared";
import { Empty, Figures, TH, useWhen } from "../paper/Lists";

/** Enough points for a small chart. Each group keeps its last value. */
const thin = (d: SeriesPoint[], most = 600) => {
  const step = Math.ceil(d.length / most);
  return step < 2 ? d : d.filter((_, i) => i % step === 0 || i === d.length - 1);
};
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function TestResult({ data, error, tested, stale, testing, asked, setup }: {
  data?: Backtest | null;
  error?: string;
  tested: boolean;
  stale: boolean;
  testing: boolean;
  /** Candles asked for. */
  asked: number;
  setup: AlgoSetup;
}) {
  const when = useWhen();
  const digits = useInstrument(setup.instrumentId)?.pricePrecision;
  const lines = useMemo(
    () => data ? [
      { id: "algo", label: "Algo", color: "var(--color-terra)", data: thin(data.equity) },
      { id: "hold", label: "Buy and hold", color: "var(--color-faint)", data: thin(data.hold), dashed: true },
    ] : [],
    [data],
  );
  if (testing && !data) return <div className="flex h-full min-h-40 items-center justify-center"><LogoLoader size={40} label="Loading past prices" /></div>;
  if (!tested) return <Empty title="Test it before it trades">See what these rules would have done on past prices, with your fees and slippage.</Empty>;
  if (error) return <Empty title="The test could not run">{error}</Empty>;
  if (!data) return <Empty title="Not enough past prices">This market is too new for these rules. Try shorter candles.</Empty>;

  const { totals: t } = data;
  const fundingMissing = data.fundingFrom === undefined ? "all of it" : data.fundingFrom - data.from > 2 * 864e5 ? `everything before ${day(data.fundingFrom)}` : "";
  return (
    <div className={cx("transition-opacity", (stale || testing) && "opacity-60")} aria-busy={testing}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 pt-3">
        <span className={cx("num text-[20px] font-semibold", dirClass(data.result))}>{percent(data.result)}</span>
        <span className="num text-[12px] text-muted">
          {money(data.start * data.result, true)} on {money(data.start)} · {day(data.from)} to {day(data.to)}
        </span>
        {stale && !testing && <span className="text-[12px] text-amber">Setup changed. Test again.</span>}
      </div>
      <div className="flex gap-4 px-3 pt-1.5 text-[11px] text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 bg-terra" />Algo</span>
        <span className="flex items-center gap-1.5"><span className="w-3.5 border-t border-dashed border-faint" />Buy and hold</span>
      </div>
      <div className="h-52 px-2 py-1">
        <SeriesChart series={lines} format={axisMoney} />
      </div>
      <Figures
        items={[
          ["Buy and hold", percent(data.holdResult), dirClass(data.holdResult), "The same money in the market the whole time, without costs or leverage"],
          ["Largest fall", percent(-data.drawdown), undefined, "From the highest value to the lowest after it, at candle closes"],
          ["Trades", t.closed],
          ["Won", t.closed ? percent(t.wins / t.closed, 0, false) : "–"],
          ["Won for each $1 lost", t.loss ? money(t.gain / t.loss) : "–", undefined, "Also called the profit factor"],
          ["Fees", money(t.fees)],
          ["Slippage", money(t.slippage), undefined, "Already part of the prices it traded at"],
          ["Funding", money(t.funding, true)],
        ]}
      />
      <div className="space-y-1 px-3 pb-3 text-[11px] leading-snug text-faint">
        {data.problem && <p className="text-amber">Some trades were skipped: {data.problem.toLowerCase()}.</p>}
        {!stale && data.candles < asked - 1 && <p>The exchange has {data.candles.toLocaleString("en-US")} candles for this test, not {asked.toLocaleString("en-US")}.</p>}
        {setup.instrumentId.split(":")[1] === "perp" && fundingMissing && t.closed > 0 && <p>Funding is not counted for {fundingMissing}.</p>}
        <p>When a candle reaches both the stop and the target, the stop counts. Past results do not tell you what comes next.</p>
      </div>
      {data.trades.length > 0 && (
        <table className="w-full border-collapse border-t border-line">
          <thead className="text-[11px] text-faint">
            <tr className="border-b border-line"><TH>Trade</TH><TH right className="hidden @md:table-cell">In</TH><TH right className="hidden @md:table-cell">Out</TH><TH right>P&L</TH></tr>
          </thead>
          <tbody>
            {data.trades.slice(-100).reverse().map((x) => (
              <tr key={x.id} className="border-b border-line/60">
                <td className="px-2 py-1.5 pl-3">
                  <span className={x.side > 0 ? "text-up" : "text-down"}>{x.side > 0 ? "Long" : "Short"}</span>
                  <span className="text-muted"> · {x.why === "rule" ? "closed by rule" : WHY[x.why].toLowerCase()}</span>
                  <span className="num block text-[11px] text-faint">{when(x.openedAt)} to {when(x.closedAt)}</span>
                </td>
                <td className="num hidden px-2 text-right @md:table-cell">{price(x.entry, digits)}</td>
                <td className="num hidden px-2 text-right @md:table-cell">{price(x.exit, digits)}</td>
                <td className={cx("num px-2 pr-3 text-right", dirClass(x.pnl))}>{money(x.pnl, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.trades.length > 100 && <p className="num px-3 py-2 text-[11px] text-faint">The latest 100 of {data.trades.length} trades.</p>}
    </div>
  );
}
