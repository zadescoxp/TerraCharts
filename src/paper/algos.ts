import type { Candle, Resolution, SeriesPoint } from "@/core/types";
import { ema, highest, lowest, ok, rsi, sma, stdev } from "../charting/math";
import { apply, emptyState, freeCash, keyOf, maxValue, NO_CASH, openPnl, roundQty, totalsOf, trade, walk, type Config, type Entry, type Side, type State, type Totals, type Trade } from "./logic";

/**
 * Algos: "buy when …, sell when …" rules on closed candles, free of browser
 * code. The same `play` runs a live algo, catches up on candles missed while
 * the app was closed, and tests an algo on past prices.
 *
 * A rule is read when a candle closes and trades at the open of the next one,
 * so it can never use a price it could not have known.
 */
export type Source =
  | "price" | "sma" | "ema" | "rsi" | "bb-upper" | "bb-lower" | "macd" | "macd-signal" | "highest" | "lowest"
  | "change" | "volume" | "volume-sma" | "number";
export interface Operand {
  source: Source;
  /** Settings of the source, in the order SOURCES lists them. For "number", the number. */
  args: number[];
}
export type Op = "crosses-above" | "crosses-below" | "above" | "below";
export interface Rule {
  left: Operand;
  op: Op;
  right: Operand;
}

interface SourceDef {
  label: string;
  /** Name, default, lowest and highest value of each setting. */
  args: [string, number, number, number][];
  /** What it can sensibly be compared with. */
  unit: "price" | "rsi" | "macd" | "percent" | "volume" | "any";
}
const LEN = (d: number): [string, number, number, number] => ["Candles", d, 2, 500];
export const SOURCES: Record<Source, SourceDef> = {
  price: { label: "Price", args: [], unit: "price" },
  sma: { label: "Moving average", args: [LEN(50)], unit: "price" },
  ema: { label: "Exponential average", args: [LEN(21)], unit: "price" },
  "bb-upper": { label: "Upper Bollinger band", args: [LEN(20), ["Width", 2, 0.1, 10]], unit: "price" },
  "bb-lower": { label: "Lower Bollinger band", args: [LEN(20), ["Width", 2, 0.1, 10]], unit: "price" },
  highest: { label: "Highest high before", args: [LEN(20)], unit: "price" },
  lowest: { label: "Lowest low before", args: [LEN(20)], unit: "price" },
  rsi: { label: "RSI", args: [LEN(14)], unit: "rsi" },
  macd: { label: "MACD", args: [["Fast", 12, 2, 500], ["Slow", 26, 2, 500]], unit: "macd" },
  "macd-signal": { label: "MACD signal", args: [["Fast", 12, 2, 500], ["Slow", 26, 2, 500], ["Signal", 9, 2, 500]], unit: "macd" },
  change: { label: "Change in %", args: [["Candles", 10, 1, 500]], unit: "percent" },
  volume: { label: "Volume", args: [], unit: "volume" },
  "volume-sma": { label: "Average volume", args: [LEN(20)], unit: "volume" },
  number: { label: "Number", args: [["Number", 0, -1e12, 1e12]], unit: "any" },
};
export const OPS: Record<Op, string> = { "crosses-above": "crosses above", "crosses-below": "crosses below", above: "is above", below: "is below" };
export const operand = (source: Source, ...args: number[]): Operand => ({ source, args: SOURCES[source].args.map(([, d], i) => args[i] ?? d) });
/** Sources that make sense next to `s`. */
export const comparable = (s: Source): Source[] =>
  (Object.keys(SOURCES) as Source[]).filter((k) => k === "number" || SOURCES[k].unit === SOURCES[s].unit);

export type Direction = "long" | "short" | "both";
export const ALGO_RES: Resolution[] = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d"];

/** What the person chooses. */
export interface AlgoSetup {
  name: string;
  instrumentId: string;
  label: string;
  resolution: Resolution;
  direction: Direction;
  /** All must hold. */
  buy: Rule[];
  sell: Rule[];
  size: { unit: "usd" | "percent"; value: number };
  leverage: number;
  /** Distance from the entry price as a fraction. */
  stop?: number;
  target?: number;
}
export interface Algo extends AlgoSetup {
  id: string;
  status: "running" | "paused";
  /** Candles that closed before this are never traded. */
  startedAt: number;
  createdAt: number;
  updatedAt: number;
  /** Last trade it could not make, and why. */
  note?: { time: number; text: string };
  deleted?: boolean;
}
export const MAX_ALGOS = 20;
export const MAX_RULES = 5;

const rule = (left: Operand, op: Op, right: Operand): Rule => ({ left, op, right });
export interface Preset {
  id: string;
  title: string;
  text: string;
  setup: Pick<AlgoSetup, "resolution" | "direction" | "buy" | "sell" | "stop" | "target">;
}
export const PRESETS: Preset[] = [
  {
    id: "cross", title: "Moving average cross", text: "Follows a trend once the short average passes the long one.",
    setup: {
      resolution: "1h", direction: "both",
      buy: [rule(operand("ema", 21), "crosses-above", operand("ema", 55))], sell: [rule(operand("ema", 21), "crosses-below", operand("ema", 55))],
    },
  },
  {
    id: "rsi", title: "RSI dip", text: "Buys after a sharp fall, but only while the longer trend is up.",
    setup: {
      resolution: "1h", direction: "long", stop: 0.03,
      buy: [rule(operand("rsi", 14), "crosses-above", operand("number", 30)), rule(operand("price"), "above", operand("sma", 200))],
      sell: [rule(operand("rsi", 14), "crosses-above", operand("number", 65))],
    },
  },
  {
    id: "breakout", title: "Breakout", text: "Buys a new high and leaves at a new low.",
    setup: {
      resolution: "4h", direction: "both",
      buy: [rule(operand("price"), "crosses-above", operand("highest", 20))], sell: [rule(operand("price"), "crosses-below", operand("lowest", 20))],
    },
  },
  {
    id: "bands", title: "Bollinger bounce", text: "Buys when price comes back inside the lower band.",
    setup: {
      resolution: "15m", direction: "long", stop: 0.02,
      buy: [rule(operand("price"), "crosses-above", operand("bb-lower", 20, 2))], sell: [rule(operand("price"), "crosses-above", operand("bb-upper", 20, 2))],
    },
  },
  {
    id: "macd", title: "MACD cross", text: "Trades each time MACD passes its signal line.",
    setup: {
      resolution: "1h", direction: "both",
      buy: [rule(operand("macd"), "crosses-above", operand("macd-signal"))], sell: [rule(operand("macd"), "crosses-below", operand("macd-signal"))],
    },
  },
];

const number = (v: number) => Number(v.toFixed(8)).toLocaleString("en-US", { maximumFractionDigits: 8 });
export function operandText({ source, args }: Operand): string {
  if (source === "number") return number(args[0]);
  if (source === "price" || source === "volume") return SOURCES[source].label.toLowerCase();
  const name = { sma: "SMA", ema: "EMA", rsi: "RSI", "bb-upper": "upper band", "bb-lower": "lower band", highest: "highest high of", lowest: "lowest low of", macd: "MACD", "macd-signal": "MACD signal", change: "% change over", "volume-sma": "average volume" }[source];
  return `${name} ${args.map(number).join("/")}`;
}
export const ruleText = (r: Rule) => `${operandText(r.left)} ${OPS[r.op]} ${operandText(r.right)}`;

// ---------------------------------------------------------------- signals

function series({ source, args: [a, b, c] }: Operand, bars: Candle[]): number[] {
  const close = () => bars.map((x) => x.close);
  const shifted = (v: number[]) => [NaN, ...v.slice(0, -1)]; // the candle itself does not count
  const macd = () => {
    const slow = ema(close(), b);
    return ema(close(), a).map((v, i) => v - slow[i]);
  };
  switch (source) {
    case "price": return close();
    case "sma": return sma(close(), a);
    case "ema": return ema(close(), a);
    case "rsi": return rsi(close(), a);
    case "bb-upper": case "bb-lower": {
      const mid = sma(close(), a), dev = stdev(close(), a);
      return mid.map((m, i) => m + (source === "bb-upper" ? b : -b) * dev[i]);
    }
    case "highest": return shifted(highest(bars.map((x) => x.high), a));
    case "lowest": return shifted(lowest(bars.map((x) => x.low), a));
    case "macd": return macd();
    case "macd-signal": return ema(macd(), c);
    case "change": return bars.map((x, i) => (i >= a ? (x.close / bars[i - a].close - 1) * 100 : NaN));
    case "volume": return bars.map((x) => x.volume);
    case "volume-sma": return sma(bars.map((x) => x.volume), a);
    case "number": return bars.map(() => a);
  }
}

export interface Signals {
  buy: boolean[];
  sell: boolean[];
}

/** For every candle, whether all the buy (sell) rules hold at its close. */
export function signals(algo: Pick<AlgoSetup, "buy" | "sell">, bars: Candle[]): Signals {
  const cache = new Map<string, number[]>();
  const get = (o: Operand) => {
    const key = `${o.source}:${o.args.join()}`;
    if (!cache.has(key)) cache.set(key, series(o, bars));
    return cache.get(key)!;
  };
  const side = (rules: Rule[]) => {
    const pairs = rules.map((r) => ({ l: get(r.left), r: get(r.right), op: r.op }));
    return bars.map((_, i) =>
      pairs.length > 0 && pairs.every(({ l, r, op }) => {
        if (!ok(l[i]) || !ok(r[i])) return false;
        if (op === "above") return l[i] > r[i];
        if (op === "below") return l[i] < r[i];
        if (!i || !ok(l[i - 1]) || !ok(r[i - 1])) return false;
        return op === "crosses-above" ? l[i - 1] <= r[i - 1] && l[i] > r[i] : l[i - 1] >= r[i - 1] && l[i] < r[i];
      }),
    );
  };
  return { buy: side(algo.buy), sell: side(algo.sell) };
}

/** Candles the rules need before they settle. Averages with a long memory need several times their length. */
export function warmup(algo: Pick<AlgoSetup, "buy" | "sell">): number {
  let most = 1;
  for (const r of [...algo.buy, ...algo.sell])
    for (const o of [r.left, r.right]) {
      const len = SOURCES[o.source].args.reduce((n, [name], i) => (name === "Width" || name === "Number" ? n : n + o.args[i]), 0);
      most = Math.max(most, ["ema", "rsi", "macd", "macd-signal"].includes(o.source) ? len * 5 : len + 1);
    }
  return Math.min(3000, most + 1);
}

// ---------------------------------------------------------------- playing candles

type Runner = AlgoSetup & { id: string };
export interface Played {
  state: State;
  entries: Entry[];
  /** A trade that could not be made. */
  problem?: string;
}

/** Trade on the signal of the candle before, at the open of `bar`. */
export function act(algo: Runner, buy: boolean, sell: boolean, s: State, bar: Candle, cfg: Config, step = 0): Played {
  const entries: Entry[] = [];
  if (buy === sell) return { state: s, entries };
  const side: Side = buy ? 1 : -1;
  const p = s.positions[keyOf(algo.id, algo.instrumentId)];
  if (p?.side === side) return { state: s, entries };
  let state = s;
  const base = { book: algo.id, instrumentId: algo.instrumentId, label: algo.label, side, time: bar.time, ref: bar.open, why: "rule" as const };
  if (p) {
    const r = trade(state, { ...base, id: `${algo.id}:${bar.time}:close`, qty: p.qty, leverage: 1, reduce: true }, cfg)!;
    state = r.state;
    entries.push(r.fill);
  }
  if (algo.direction !== "both" && (algo.direction === "long") !== buy) return { state, entries };
  // A share of the balance leaves room for the fee, so 100% can trade.
  const most = maxValue(freeCash(state), algo.leverage, { ...cfg, slippage: 0 });
  const value = algo.size.unit === "usd" ? algo.size.value : Math.min(state.cash * algo.size.value, most);
  if (value > most * (1 + 1e-9) || !(most > 0)) return { state, entries, problem: NO_CASH };
  const price = bar.open * (1 + side * cfg.slippage);
  const qty = roundQty(value / price, step);
  if (!qty) return { state, entries, problem: "The size is smaller than this market allows" };
  const r = trade(state, {
    ...base, id: `${algo.id}:${bar.time}:open`, qty, leverage: algo.leverage,
    sl: algo.stop ? price * (1 - side * algo.stop) : undefined, tp: algo.target ? price * (1 + side * algo.target) : undefined,
  }, cfg);
  if (!r) return { state, entries, problem: NO_CASH };
  return { state: r.state, entries: [...entries, r.fill] };
}

/** One candle of an algo's life: act on the last signal at its open, then live through its prices. */
export function play(algo: Runner, bars: Candle[], i: number, sig: Signals, s: State, cfg: Config, step = 0, decide = true): Played {
  const first = decide && i > 0 ? act(algo, sig.buy[i - 1], sig.sell[i - 1], s, bars[i], cfg, step) : { state: s, entries: [] };
  const then = walk(first.state, [], algo.instrumentId, bars[i], cfg, (book) => book === algo.id, bars[i].time + 1);
  return { ...first, state: then.state, entries: [...first.entries, ...then.entries] };
}

export interface Backtest {
  from: number;
  to: number;
  candles: number;
  start: number;
  /** Balance with open profit at every close. */
  equity: SeriesPoint[];
  /** The same money left in the market instead, without costs or leverage. */
  hold: SeriesPoint[];
  trades: Trade[];
  totals: Totals;
  /** Open profit at the last price. */
  open: number;
  /** Fractions of the starting balance, and of the highest balance before the fall. */
  result: number;
  holdResult: number;
  drawdown: number;
  /** First funding payment covered, when funding is on and there is any. */
  fundingFrom?: number;
  problem?: string;
}

/**
 * Run an algo over past candles. `funding` holds the rate of each payment. The
 * first `skip` candles only feed the indicators. Null when too few are left.
 */
export function backtest(setup: AlgoSetup, bars: Candle[], cfg: Config, start: number, funding: SeriesPoint[] = [], step = 0, skip = 0): Backtest | null {
  if (bars.length - skip < 3) return null;
  const algo: Runner = { ...setup, id: "test" };
  const sig = signals(algo, bars);
  const key = keyOf(algo.id, algo.instrumentId);
  const equity: SeriesPoint[] = [], hold: SeriesPoint[] = [];
  let state = emptyState(start);
  let top = start, drawdown = 0, problem: string | undefined;
  const paid = cfg.funding ? [...funding].filter((f) => f.time >= bars[skip].time && Number.isFinite(f.value)).sort((a, b) => a.time - b.time) : [];
  let f = 0;
  for (let i = skip; i < bars.length; i++) {
    const bar = bars[i];
    const r = play(algo, bars, i, sig, state, cfg, step);
    problem ??= r.problem;
    // Funding falls due inside the candle. Charge it to what was held when the candle opened.
    const until = bars[i + 1]?.time ?? Infinity;
    const held = state.positions[key];
    state = r.state;
    for (; f < paid.length && paid[f].time < until; f++) {
      const p = state.positions[key];
      if (!held || !p || p.id !== held.id) continue;
      const amount = -p.side * p.qty * bar.open * paid[f].value;
      state = apply(state, { kind: "funding", id: `f${paid[f].time}`, time: paid[f].time, book: algo.id, instrumentId: algo.instrumentId, label: algo.label, rate: paid[f].value, amount });
    }
    const p = state.positions[key];
    const value = state.cash + (p ? openPnl(p, bar.close) : 0);
    equity.push({ time: bar.time, value });
    hold.push({ time: bar.time, value: (start * bar.close) / bars[skip].open });
    top = Math.max(top, value);
    drawdown = Math.max(drawdown, top > 0 ? (top - value) / top : 0);
    if (freeCash(state) <= 0 && !p) break; // nothing left to trade with
  }
  const last = bars[bars.length - 1];
  const p = state.positions[key];
  return {
    from: bars[skip].time, to: last.time, candles: bars.length - skip, start, equity, hold, trades: state.trades, totals: totalsOf(state), open: p ? openPnl(p, last.close) : 0,
    result: equity[equity.length - 1].value / start - 1, holdResult: last.close / bars[skip].open - 1, drawdown, fundingFrom: paid[0]?.time, problem,
  };
}

// ---------------------------------------------------------------- checking and reading

/** What stops this setup from running, in words. Empty when it is ready. */
export function setupProblem(a: AlgoSetup): string {
  if (!a.name.trim()) return "Give the algo a name.";
  if (!a.buy.length && !a.sell.length) return "Add at least one rule.";
  if (a.direction !== "short" && !a.buy.length) return "Add a rule for when to buy.";
  if (a.direction !== "long" && !a.sell.length) return "Add a rule for when to sell.";
  const exit = a.direction === "long" ? a.sell : a.direction === "short" ? a.buy : null;
  if (exit && !exit.length && !a.stop && !a.target) return "Say when to close: add a rule, a stop loss or a take profit.";
  if (!(a.size.value > 0)) return "Enter a size above zero.";
  for (const r of [...a.buy, ...a.sell])
    for (const o of [r.left, r.right])
      for (const [i, [name, , lo, hi]] of SOURCES[o.source].args.entries())
        if (!(o.args[i] >= lo && o.args[i] <= hi)) return `${SOURCES[o.source].label}: ${name.toLowerCase()} must be from ${lo} to ${hi}.`;
  if (a.stop !== undefined && !(a.stop > 0 && a.stop < 1)) return "The stop loss must be above 0% and below 100%.";
  if (a.target !== undefined && !(a.target > 0 && a.target <= 10)) return "The take profit must be above 0% and at most 1,000%.";
  return "";
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown, max = 200): v is string => typeof v === "string" && v.length <= max;

const isOperand = (o: unknown): o is Operand =>
  isObj(o) && text(o.source) && Object.hasOwn(SOURCES, o.source) && Array.isArray(o.args) && o.args.length === SOURCES[o.source as Source].args.length && o.args.every(num);
const isRules = (v: unknown): v is Rule[] =>
  Array.isArray(v) && v.length <= MAX_RULES && v.every((r) => isObj(r) && isOperand(r.left) && isOperand(r.right) && Object.hasOwn(OPS, r.op as string));

export function isSetup(a: unknown): a is AlgoSetup {
  return (
    isObj(a) && text(a.name, 80) && text(a.instrumentId) && text(a.label) && ALGO_RES.includes(a.resolution as Resolution) &&
    ["long", "short", "both"].includes(a.direction as string) && isRules(a.buy) && isRules(a.sell) &&
    isObj(a.size) && ["usd", "percent"].includes(a.size.unit as string) && num(a.size.value) &&
    num(a.leverage) && a.leverage >= 1 && a.leverage <= 100 && [a.stop, a.target].every((v) => v === undefined || num(v))
  );
}
export const isAlgo = (a: unknown): a is Algo =>
  isSetup(a) && text((a as Algo).id) && ["running", "paused"].includes((a as Algo).status) && [(a as Algo).startedAt, (a as Algo).createdAt, (a as Algo).updatedAt].every(num);

const KEEP_DELETED_MS = 30 * 864e5;
export function mergeAlgos(a: Algo[], b: Algo[], now: number): Algo[] {
  const byId = new Map(a.map((x) => [x.id, x]));
  for (const x of b) if (!byId.has(x.id) || x.updatedAt > byId.get(x.id)!.updatedAt) byId.set(x.id, x);
  return [...byId.values()]
    .filter((x) => !x.deleted || now - x.updatedAt < KEEP_DELETED_MS)
    .sort((x, y) => y.createdAt - x.createdAt || (x.id < y.id ? -1 : 1));
}
