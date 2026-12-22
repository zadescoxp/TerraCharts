"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import type { Instrument, Resolution } from "@/core/types";
import { useInstrument } from "@/data/instruments";
import { VENUE_LABEL } from "@/data/logos";
import {
  ALGO_RES, backtest, comparable, MAX_RULES, operand, OPS, PRESETS, setupProblem, SOURCES, warmup,
  type AlgoSetup, type Backtest, type Op, type Operand, type Rule, type Source,
} from "@/paper/algos";
import { fetchBars, fetchFunding } from "@/paper/history";
import { addAlgo, getConfig, tradable, useConfig, usePaper } from "@/paper/store";
import { plain, typed } from "@/paper/text";
import { Choice, field, MarketLogo, Num } from "@/paper/ui";
import { usePalette } from "@/shell/palette";
import { Slider } from "@/shell/Slider";
import { cx } from "../chart/ui";
import { TestResult } from "./TestResult";

const select = "h-8 min-w-0 rounded-lg border border-line-strong bg-surface px-2 text-[12px] outline-none focus:border-terra phone:h-10 phone:text-[16px]";

interface Outcome {
  key: string;
  data?: Backtest | null;
  error?: string;
}

export function Builder({ draft, onChange, candles, onCandles, onStarted }: {
  draft: AlgoSetup;
  onChange: (d: AlgoSetup) => void;
  candles: number;
  onCandles: (n: number) => void;
  onStarted: () => void;
}) {
  const inst = useInstrument(draft.instrumentId);
  const cfg = useConfig();
  const start = usePaper().account!.start;
  const [outcome, setOutcome] = useState<Outcome>();
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const job = useRef<AbortController>(undefined);
  useEffect(() => () => job.current?.abort(), []);

  const set = (p: Partial<AlgoSetup>) => {
    setError("");
    onChange({ ...draft, ...p });
  };
  const key = JSON.stringify([{ ...draft, name: "" }, candles, start, { ...cfg, updatedAt: 0, notify: 0, leverage: 0 }]);
  const problem = !inst ? "This market is not available right now. Wait a moment or choose another." : setupProblem(draft) || (tradable(inst) ? "" : "This market is not priced in dollars.");

  const test = async () => {
    job.current?.abort();
    const { signal } = (job.current = new AbortController());
    setTesting(true);
    try {
      const need = warmup(draft);
      const bars = await fetchBars(draft.instrumentId, draft.resolution, candles + need, undefined, signal);
      bars.pop(); // still open
      let funding: Awaited<ReturnType<typeof fetchFunding>> = [];
      if (getConfig().funding && inst?.kind === "perp" && bars.length)
        funding = await fetchFunding(draft.instrumentId, bars[Math.min(need, bars.length - 1)].time, Date.now(), signal).catch((e) => {
          if (signal.aborted) throw e;
          return []; // the result says that funding is missing
        });
      if (signal.aborted) return;
      setOutcome({ key, data: backtest(draft, bars, getConfig(), start, funding, inst?.linear ? inst.stepSize : 0, need) });
    } catch (e) {
      if (signal.aborted) return;
      setOutcome({ key, error: (e as Error).message });
    }
    setTesting(false);
  };

  const begin = () => {
    const wrong = problem || addAlgo({ ...draft, label: inst!.label });
    if (wrong) setError(wrong);
    else onStarted();
  };
  const both = draft.direction === "both";
  const titles = { long: ["Buy when", "Sell to close when"], short: ["Buy to close when", "Sell when"], both: ["Buy when", "Sell when"] }[draft.direction];
  const rules = [["buy", titles[0]], ["sell", titles[1]]] as const;

  return (
    <div className="flex h-full flex-col overflow-y-auto @3xl:flex-row @3xl:overflow-hidden">
      <form className="shrink-0 @3xl:flex @3xl:w-[372px] @3xl:flex-col @3xl:border-r @3xl:border-line" onSubmit={(e) => (e.preventDefault(), void test())} aria-label="Algo setup">
        <div className="min-h-0 space-y-4 p-3 @3xl:flex-1 @3xl:overflow-y-auto">
          <label className="block text-[12px] text-muted">
            <span className="mb-1 block">Start from</span>
            <select
              className={cx(select, "w-full text-text")}
              value=""
              onChange={(e) => {
                const p = PRESETS.find((x) => x.id === e.target.value);
                if (p) set({ stop: undefined, target: undefined, ...structuredClone(p.setup), name: p.title });
              }}
            >
              <option value="">Choose an example…</option>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            <span className="mt-1.5 block text-[11px] leading-snug text-faint">{PRESETS.find((p) => p.title === draft.name)?.text ?? "Examples to change as you like, not advice."}</span>
          </label>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              aria-label="Market"
              onClick={() => usePalette.getState().pickInstrument((i: Instrument) => set({ instrumentId: i.id, label: i.label }), ["perp", "future"])}
              className="flex h-10 min-w-0 items-center gap-2 rounded-lg border border-line-strong bg-surface px-2.5 text-left hover:bg-white/4"
            >
              <MarketLogo id={draft.instrumentId} label={draft.label} size={20} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                {draft.label} <span className="text-[11px] font-normal text-muted">{inst && VENUE_LABEL[inst.venue]}</span>
              </span>
              <ChevronDown size={13} className="shrink-0 text-faint" />
            </button>
            <select aria-label="Candle length" className={cx(select, "h-10 text-[13px]")} value={draft.resolution} onChange={(e) => set({ resolution: e.target.value as Resolution })}>
              {ALGO_RES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          <Choice label="Direction" value={draft.direction} options={[["long", "Long only"], ["short", "Short only"], ["both", "Long and short"]]} onChange={(direction) => set({ direction })} />

          {rules.map(([side, title]) => (
            <Rules key={side} title={title} rules={draft[side]} onChange={(r) => set({ [side]: r })} optional={!both && (side === "buy") === (draft.direction === "short")} />
          ))}

          <div className="space-y-3 border-t border-line pt-3">
            <SizeField size={draft.size} onChange={(size) => set({ size })} />
            <Slider label="Leverage" className="w-full min-w-0" value={draft.leverage} min={1} max={100} origin={1} format={(v) => `${v}×`} onChange={(leverage) => set({ leverage })} />
            <div className="flex gap-2">
              <Percent label="Stop loss" value={draft.stop} onChange={(stop) => set({ stop })} />
              <Percent label="Take profit" value={draft.target} onChange={(target) => set({ target })} />
            </div>
          </div>

          <label className="block text-[12px] text-muted">
            <span className="mb-1 block">Name</span>
            <input maxLength={60} value={draft.name} onChange={(e) => set({ name: e.target.value })} className={cx(field, "text-text")} />
          </label>
          <p className="text-[11px] leading-snug text-faint">
            Rules are read when a candle closes and trade at the next open. Algos run while TerraCharts is open and catch up from candles when you return.
          </p>
        </div>

        <div className="space-y-2 border-t border-line p-3">
          {(error || problem) && <p role="alert" className="text-[12px] text-amber">{error || problem}</p>}
          <div className="flex gap-2">
            <select aria-label="Candles to test on" className={cx(select, "num")} value={candles} onChange={(e) => onCandles(Number(e.target.value))}>
              {[1000, 3000, 10_000].map((n) => <option key={n} value={n}>{n.toLocaleString("en-US")} candles</option>)}
            </select>
            <button disabled={!!problem || testing} className="h-8 flex-1 whitespace-nowrap rounded-lg border border-line-strong px-3 text-[12px] font-medium hover:bg-white/5 disabled:opacity-40 phone:h-10">
              {testing ? "Testing…" : "Test"}
            </button>
            <button type="button" disabled={!!problem} onClick={begin} className="btn-primary h-8 flex-1 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold disabled:opacity-40 phone:h-10">
              Start algo
            </button>
          </div>
        </div>
      </form>
      <div className="min-w-0 flex-1 border-line max-@3xl:border-t @3xl:overflow-y-auto">
        <TestResult data={outcome?.data} error={outcome?.error} tested={!!outcome} stale={!!outcome && outcome.key !== key} testing={testing} asked={candles} setup={draft} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- rules

function Rules({ title, rules, onChange, optional }: { title: string; rules: Rule[]; onChange: (r: Rule[]) => void; optional: boolean }) {
  const set = (i: number, r: Rule) => onChange(rules.map((x, j) => (j === i ? r : x)));
  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-center text-[12px] font-medium">
        {title}
        {optional && !rules.length && <span className="ml-1.5 font-normal text-faint">optional with a stop or target</span>}
      </legend>
      <div className="space-y-1.5">
        {rules.map((r, i) => (
          <div key={i}>
            {i > 0 && <div className="py-0.5 pl-1 text-[11px] text-faint">and</div>}
            <div className="flex items-start gap-1 rounded-lg bg-white/3 p-1.5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <OperandField
                  label="First value"
                  value={r.left}
                  sources={(Object.keys(SOURCES) as Source[]).filter((s) => s !== "number")}
                  onChange={(left) => {
                    const fits = comparable(left.source).includes(r.right.source);
                    set(i, { ...r, left, right: fits ? r.right : operand("number", SOURCES[left.source].unit === "rsi" ? 50 : 0) });
                  }}
                />
                <select aria-label="Comparison" className={cx(select, "w-full")} value={r.op} onChange={(e) => set(i, { ...r, op: e.target.value as Op })}>
                  {(Object.keys(OPS) as Op[]).map((o) => <option key={o} value={o}>{OPS[o]}</option>)}
                </select>
                <OperandField label="Second value" value={r.right} sources={comparable(r.left.source)} onChange={(right) => set(i, { ...r, right })} />
              </div>
              <button type="button" aria-label="Remove rule" title="Remove rule" onClick={() => onChange(rules.filter((_, j) => j !== i))} className="flex size-7 shrink-0 items-center justify-center rounded-md text-faint hover:bg-white/8 hover:text-text">
                <X size={13} />
              </button>
            </div>
          </div>
        ))}
        {rules.length < MAX_RULES && (
          <button
            type="button"
            onClick={() => onChange([...rules, { left: operand("price"), op: "above", right: operand("sma", 200) }])}
            className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[12px] text-muted hover:bg-white/5 hover:text-text phone:h-10"
          >
            <Plus size={13} /> {rules.length ? "And another rule" : "Add a rule"}
          </button>
        )}
      </div>
    </fieldset>
  );
}

function OperandField({ label, value, sources, onChange }: { label: string; value: Operand; sources: Source[]; onChange: (o: Operand) => void }) {
  return (
    <div className="flex gap-1.5">
      <select aria-label={label} className={cx(select, "flex-1")} value={value.source} onChange={(e) => onChange(operand(e.target.value as Source))}>
        {sources.map((s) => <option key={s} value={s}>{SOURCES[s].label}</option>)}
      </select>
      {SOURCES[value.source].args.map(([name, , lo, hi], i) => (
        <Setting key={`${value.source}${i}`} label={`${SOURCES[value.source].label}: ${name.toLowerCase()}`} title={name} value={value.args[i]} ok={(v) => v >= lo && v <= hi} onChange={(v) => onChange({ ...value, args: value.args.map((a, j) => (j === i ? v : a)) })} wide={value.source === "number"} />
      ))}
    </div>
  );
}

/** Keeps what is typed until it is a number, so a field can be emptied and refilled. */
function useTyped(value: number | undefined, onChange: (v: number) => void, scale = 1) {
  const [text, setText] = useState(value === undefined ? "" : plain(value * scale));
  const [from, setFrom] = useState(value);
  if (!Object.is(from, value)) {
    // Changed from outside, by an example for instance.
    setFrom(value);
    if (value === undefined ? text.trim() !== "" : !(Math.abs(typed(text) / scale - value) < 1e-9)) setText(value === undefined || Number.isNaN(value) ? text : plain(value * scale));
  }
  return [text, (s: string) => (setText(s), onChange(typed(s) / scale))] as const;
}

function Setting({ label, title, value, ok, onChange, wide }: { label: string; title: string; value: number; ok: (v: number) => boolean; onChange: (v: number) => void; wide?: boolean }) {
  const [text, change] = useTyped(value, onChange);
  return (
    <input inputMode="decimal" aria-label={label} title={title} aria-invalid={!ok(typed(text)) || undefined} value={text} onChange={(e) => change(e.target.value)}
      className={cx("num", select, wide ? "w-24" : "w-12 text-center", !ok(typed(text)) && "border-amber")} />
  );
}

function Percent({ label, value, onChange }: { label: string; value?: number; onChange: (v: number | undefined) => void }) {
  const [text, change] = useTyped(value, (v) => onChange(v), 100);
  return <Num className="flex-1" label={label} value={text} unit="%" placeholder="None" onChange={(s) => (change(s), !s.trim() && onChange(undefined))} />;
}

function SizeField({ size, onChange }: { size: AlgoSetup["size"]; onChange: (s: AlgoSetup["size"]) => void }) {
  const share = size.unit === "percent";
  const [text, change] = useTyped(size.value, (value) => onChange({ ...size, value }), share ? 100 : 1);
  return (
    <div className="flex items-end gap-2">
      <Num className="flex-1" label="Size of each trade" value={text} unit={share ? "%" : "USD"} onChange={change} />
      <select aria-label="Size unit" className={select} value={size.unit} onChange={(e) => onChange(e.target.value === "usd" ? { unit: "usd", value: 1000 } : { unit: "percent", value: 0.25 })}>
        <option value="percent">of the balance</option>
        <option value="usd">in dollars</option>
      </select>
    </div>
  );
}
