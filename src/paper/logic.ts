import type { Candle, SeriesPoint } from "@/core/types";

/**
 * Paper trading rules, free of browser code so they can be tested.
 *
 * The ledger (fills, funding payments and stop changes) is the only record of
 * what happened. Balance, positions and statistics are always worked out from
 * it. Entries that can come from more than one device have a predictable id, so
 * a stop that two open devices both notice still counts once.
 *
 * Every market is treated as settled in dollars, with one position per market
 * and book, and its own margin: a position can lose no more than its margin.
 */
export type Side = 1 | -1;

export interface Config {
  updatedAt: number;
  /** Fractions of the traded value: 0.0005 = 0.05%. A negative maker fee is a rebate. */
  takerFee: number;
  makerFee: number;
  /** How much worse than the last price a market or stop order fills, as a fraction. */
  slippage: number;
  /** Margin left when a position is liquidated, as a fraction of its value. */
  maintenance: number;
  /** Suggested for new orders and algos. */
  leverage: number;
  /** Pay and receive the exchange's funding on perpetuals. */
  funding: boolean;
  /** Say when a resting order, stop or algo trades. */
  notify: boolean;
  /** Show buy and sell buttons on charts, and place orders from a price. */
  onChart: boolean;
}

export const DEFAULT_CONFIG: Config = {
  updatedAt: 0, takerFee: 0.0005, makerFee: 0.0002, slippage: 0.0005, maintenance: 0.005, leverage: 1, funding: true, notify: true, onChart: true,
};
export const BOUNDS = {
  takerFee: [0, 0.01], makerFee: [-0.001, 0.01], slippage: [0, 0.05], maintenance: [0, 0.05], leverage: [1, 100], start: [100, 100_000_000],
} as const;
export const DEFAULT_START = 10_000;

export type Why = "market" | "limit" | "stop" | "stop-loss" | "take-profit" | "liquidation" | "rule" | "expiry" | "removed";
export const WHY: Record<Why, string> = {
  market: "Market order", limit: "Limit order", stop: "Stop order", "stop-loss": "Stop loss", "take-profit": "Take profit",
  liquidation: "Liquidated", rule: "Algo", expiry: "Contract expired", removed: "Market gone",
};

interface EntryBase {
  id: string;
  time: number;
  /** "" for trades by hand, otherwise the algo's id. Each book has its own positions. */
  book: string;
  instrumentId: string;
  /** Market name to show before instruments load, e.g. "BTC-PERP". */
  label: string;
}
export interface Fill extends EntryBase {
  kind: "fill";
  side: Side;
  /** In coins. */
  qty: number;
  price: number;
  /** Price before slippage. */
  ref: number;
  fee: number;
  why: Why;
  leverage: number;
  /** Only makes a position smaller. */
  reduce?: boolean;
  sl?: number;
  tp?: number;
}
export interface Funding extends EntryBase {
  kind: "funding";
  rate: number;
  /** Added to the balance; negative when paid. */
  amount: number;
}
/** New stop loss and take profit on an open position. */
export interface Levels extends EntryBase {
  kind: "levels";
  sl?: number;
  tp?: number;
}
export type Entry = Fill | Funding | Levels;

export interface Position {
  /** Id of the fill that opened it. */
  id: string;
  book: string;
  instrumentId: string;
  label: string;
  side: Side;
  qty: number;
  entry: number;
  margin: number;
  openedAt: number;
  /** Largest size so far. */
  peak: number;
  sl?: number;
  tp?: number;
  /** Already in the balance: fees, funding and partial closes. */
  banked: number;
}
export interface Trade {
  id: string;
  book: string;
  instrumentId: string;
  label: string;
  side: Side;
  qty: number;
  entry: number;
  exit: number;
  openedAt: number;
  closedAt: number;
  why: Why;
  /** After fees and funding. */
  pnl: number;
}
/** Running totals of one book. `pnl` is everything that reached the balance. */
export interface Totals {
  pnl: number;
  closed: number;
  wins: number;
  gain: number;
  loss: number;
  fees: number;
  slippage: number;
  funding: number;
  volume: number;
}
export interface State {
  cash: number;
  positions: Record<string, Position>;
  books: Record<string, Totals>;
  trades: Trade[];
}

const ZERO: Totals = { pnl: 0, closed: 0, wins: 0, gain: 0, loss: 0, fees: 0, slippage: 0, funding: 0, volume: 0 };
export const emptyState = (cash: number): State => ({ cash, positions: {}, books: {}, trades: [] });
export const keyOf = (book: string, instrumentId: string) => `${book}|${instrumentId}`;
export const totalsOf = (s: State, book?: string): Totals => {
  if (book !== undefined) return s.books[book] ?? ZERO;
  const sum = { ...ZERO };
  for (const t of Object.values(s.books)) for (const k of Object.keys(sum) as (keyof Totals)[]) sum[k] += t[k];
  return sum;
};
export const usedMargin = (s: State) => Object.values(s.positions).reduce((n, p) => n + p.margin, 0);
/** What new positions can still use. */
export const freeCash = (s: State) => s.cash - usedMargin(s);
export const openPnl = (p: Position, price: number) => (price - p.entry) * p.qty * p.side;

/** Apply one entry. Returns the same object when the entry has nothing to act on. */
export function apply(s: State, e: Entry): State {
  const key = keyOf(e.book, e.instrumentId);
  const p = s.positions[key];
  const put = (next: Position | null, cash: number, add: Partial<Totals>, trade?: Trade): State => {
    const positions = { ...s.positions };
    if (next) positions[key] = next;
    else delete positions[key];
    const t = { ...(s.books[e.book] ?? ZERO) };
    for (const [k, v] of Object.entries(add) as [keyof Totals, number][]) t[k] += v;
    t.pnl += cash;
    return { cash: s.cash + cash, positions, books: { ...s.books, [e.book]: t }, trades: trade ? [...s.trades, trade] : s.trades };
  };

  if (e.kind === "levels") return p ? put({ ...p, sl: e.sl, tp: e.tp }, 0, {}) : s;
  if (e.kind === "funding") return p ? put({ ...p, banked: p.banked + e.amount }, e.amount, { funding: e.amount }) : s;

  const closes = p && p.side !== e.side ? Math.min(e.qty, p.qty) : 0;
  let opens = e.reduce ? 0 : e.qty - closes;
  if (opens < e.qty * 1e-9) opens = 0;
  const done = closes + opens;
  if (!(done > 0)) return s;
  const fee = (e.fee * done) / e.qty;
  const costs = { fees: fee, slippage: Math.abs(e.price - e.ref) * done, volume: done * e.price };

  let pos: Position | null = p ?? null;
  let pnl = 0;
  let trade: Trade | undefined;
  if (p && closes) {
    // A liquidation takes the margin, whatever the price did in between.
    pnl = e.why === "liquidation" ? -p.margin : (e.price - p.entry) * closes * p.side;
    const left = p.qty - closes;
    const banked = p.banked + pnl - (fee * closes) / done;
    if (left > p.peak * 1e-9) pos = { ...p, qty: left, margin: (p.margin * left) / p.qty, banked };
    else {
      pos = null;
      trade = {
        id: p.id, book: p.book, instrumentId: p.instrumentId, label: p.label, side: p.side, qty: p.peak, entry: p.entry,
        exit: e.price, openedAt: p.openedAt, closedAt: e.time, why: e.why, pnl: banked,
      };
    }
  }
  if (opens) {
    const value = opens * e.price;
    const share = (fee * opens) / done;
    pos = pos
      ? {
          ...pos, qty: pos.qty + opens, entry: (pos.entry * pos.qty + value) / (pos.qty + opens), margin: pos.margin + value / e.leverage,
          peak: Math.max(pos.peak, pos.qty + opens), sl: e.sl ?? pos.sl, tp: e.tp ?? pos.tp, banked: pos.banked - share,
        }
      : {
          id: e.id, book: e.book, instrumentId: e.instrumentId, label: e.label, side: e.side, qty: opens, entry: e.price,
          margin: value / e.leverage, openedAt: e.time, peak: opens, sl: e.sl, tp: e.tp, banked: -share,
        };
  }
  const won = trade ? { closed: 1, wins: trade.pnl > 0 ? 1 : 0, gain: Math.max(0, trade.pnl), loss: Math.max(0, -trade.pnl) } : {};
  return put(pos, pnl - fee, { ...costs, ...won }, trade);
}

/** Where the margin runs out. Undefined when it cannot (a long without leverage). */
export function liquidationPrice(p: Pick<Position, "side" | "qty" | "entry" | "margin">, maintenance: number): number | undefined {
  const value = p.entry * p.qty;
  // Never more than half the opening margin, or high leverage would be liquidated at once.
  const keep = Math.min(maintenance, p.margin / value / 2);
  const price = (value - p.side * p.margin) / (p.qty * (1 - p.side * keep));
  return price > value * 1e-9 / p.qty ? price : undefined;
}

// ---------------------------------------------------------------- orders

export interface Order {
  id: string;
  instrumentId: string;
  label: string;
  side: Side;
  type: "limit" | "stop";
  price: number;
  qty: number;
  leverage: number;
  reduce?: boolean;
  sl?: number;
  tp?: number;
  status: "open" | "filled" | "cancelled";
  /** Why it was cancelled, when that was not the person's choice. */
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Intent extends Omit<Fill, "kind" | "price" | "fee"> {
  /** The order was already resting: no slippage, and the maker fee. */
  maker?: boolean;
  /** Worst price accepted. */
  limit?: number;
}
export const NO_CASH = "Not enough free balance";

/** Fill at `ref`, made worse by slippage. Null when the margin is not there. */
export function trade(s: State, { maker, limit, ...i }: Intent, cfg: Config): { state: State; fill: Fill } | null {
  const slipped = maker ? i.ref : i.ref * (1 + i.side * cfg.slippage);
  const price = limit === undefined ? slipped : i.side > 0 ? Math.min(slipped, limit) : Math.max(slipped, limit);
  const fee = i.why === "liquidation" || i.why === "removed" || i.why === "expiry" ? 0 : i.qty * price * (maker ? cfg.makerFee : cfg.takerFee);
  const fill: Fill = { kind: "fill", ...i, price, fee };
  const state = apply(s, fill);
  const p = s.positions[keyOf(i.book, i.instrumentId)];
  const opens = !i.reduce && (!p || p.side === i.side || i.qty > p.qty);
  return opens && freeCash(state) < -1e-6 ? null : { state, fill };
}

/** Round down to what the exchange can trade. Inverse contracts are sized in dollars there, so they keep coin decimals. */
export function roundQty(qty: number, step = 0): number {
  if (!(qty > 0)) return 0;
  if (!(step > 0)) step = 10 ** (Math.floor(Math.log10(qty)) - 7);
  return Number((Math.floor(qty / step + 1e-7) * step).toPrecision(12));
}

/** Largest order value the free balance can carry, fees and slippage included. */
export const maxValue = (free: number, leverage: number, cfg: Config) =>
  Math.max(0, free) / ((1 / leverage + cfg.takerFee) * (1 + cfg.slippage));

/** What is wrong with a stop loss and take profit around a price. */
export function levelsProblem(side: Side, price: number, sl?: number, tp?: number): string {
  if (sl !== undefined && !(sl > 0)) return "Enter a stop loss above zero.";
  if (tp !== undefined && !(tp > 0)) return "Enter a take profit above zero.";
  if (sl !== undefined && (price - sl) * side <= 0) return `The stop loss has to be ${side > 0 ? "below" : "above"} the price.`;
  if (tp !== undefined && (tp - price) * side <= 0) return `The take profit has to be ${side > 0 ? "above" : "below"} the price.`;
  return "";
}

/** The two orders that can wait at a price: one buys, one sells. At the last price itself, nothing waits. */
export function waitingAt(price: number, last: number): { side: Side; type: Order["type"] }[] {
  if (price === last) return [];
  return price < last ? [{ side: 1, type: "limit" }, { side: -1, type: "stop" }] : [{ side: -1, type: "limit" }, { side: 1, type: "stop" }];
}

/** Why an order cannot wait at this price, or "". */
export function waitProblem(side: Side, type: Order["type"], price: number, last: number): string {
  if (!(price > 0)) return "Enter a price above zero.";
  if (waitingAt(price, last).some((o) => o.side === side && o.type === type)) return "";
  const below = (type === "limit") === (side > 0);
  return `A ${side > 0 ? "buy" : "sell"} ${type} has to be ${below ? "below" : "above"} the price.`;
}

// ---------------------------------------------------------------- prices

export interface Step {
  state: State;
  entries: Entry[];
  /** Orders that changed. */
  orders: Order[];
}

/** A new price for one market: liquidations, stops, targets and resting orders. `mine` limits it to some books. */
export function tick(s: State, orders: Order[], instrumentId: string, price: number, time: number, cfg: Config, mine: (book: string) => boolean = () => true): Step {
  const entries: Entry[] = [];
  const changed: Order[] = [];
  let state = s;
  if (!(price > 0) || !Number.isFinite(price)) return { state, entries, orders: changed };

  for (const p of Object.values(s.positions)) {
    if (p.instrumentId !== instrumentId || !mine(p.book)) continue;
    const reached = (level: number | undefined, dir: Side) => level !== undefined && (price - level) * dir >= 0;
    const against = -p.side as Side;
    const liq = liquidationPrice(p, cfg.maintenance);
    const hit =
      reached(liq, against) ? { why: "liquidation" as const, ref: liq!, maker: true }
      : reached(p.sl, against) ? { why: "stop-loss" as const, ref: price, maker: false }
      : reached(p.tp, p.side) ? { why: "take-profit" as const, ref: p.tp!, maker: true }
      : null;
    if (!hit) continue;
    const r = trade(state, {
      id: `${p.id}:exit`, time, book: p.book, instrumentId, label: p.label, side: against, qty: p.qty, leverage: 1, reduce: true, ...hit,
    }, cfg)!;
    state = r.state;
    entries.push(r.fill);
  }

  if (mine(""))
    for (const o of orders) {
      if (o.instrumentId !== instrumentId || o.status !== "open") continue;
      const dir = (o.type === "limit" ? -o.side : o.side) as Side;
      if ((price - o.price) * dir < 0) continue;
      const id = `${o.id}:fill`;
      const p = state.positions[keyOf("", instrumentId)];
      if (o.reduce && (!p || p.side === o.side)) {
        changed.push({ ...o, status: "cancelled", note: "No position to reduce", updatedAt: time });
        continue;
      }
      const limit = o.type === "limit";
      const r = trade(state, {
        id, time, book: "", instrumentId, label: o.label, side: o.side, qty: o.qty, leverage: o.leverage, reduce: o.reduce, sl: o.sl, tp: o.tp,
        why: o.type, ref: limit ? o.price : price, maker: limit,
      }, cfg);
      changed.push({ ...o, status: r ? "filled" : "cancelled", note: r ? undefined : NO_CASH, updatedAt: time });
      if (!r) continue;
      state = r.state;
      entries.push(r.fill);
    }
  return { state, entries, orders: changed };
}

/** Prices that would make `tick` do something. */
function triggers(s: State, orders: Order[], instrumentId: string, cfg: Config, mine: (book: string) => boolean): number[] {
  const out: (number | undefined)[] = [];
  for (const p of Object.values(s.positions))
    if (p.instrumentId === instrumentId && mine(p.book)) out.push(liquidationPrice(p, cfg.maintenance), p.sl, p.tp);
  if (mine("")) for (const o of orders) if (o.instrumentId === instrumentId && o.status === "open") out.push(o.price);
  return out.filter((v) => v !== undefined);
}

/**
 * Replay one candle. Only its four prices are known, so the order in between is
 * assumed: with a position open, the side that hurts it comes first. When a
 * candle reaches both the stop and the target, the stop counts.
 */
export function walk(s: State, orders: Order[], instrumentId: string, bar: Candle, cfg: Config, mine: (book: string) => boolean = () => true, start = bar.time): Step {
  let state = s;
  let open = orders;
  let n = 0;
  const entries: Entry[] = [];
  const changed = new Map<string, Order>();
  const at = (price: number) => {
    const r = tick(state, open, instrumentId, price, start + n++, cfg, mine);
    state = r.state;
    entries.push(...r.entries);
    for (const o of r.orders) changed.set(o.id, o);
    if (r.orders.length) open = open.map((o) => changed.get(o.id) ?? o);
  };
  if (!triggers(state, open, instrumentId, cfg, mine).length) return { state, entries, orders: [] };

  const net = Object.values(s.positions).reduce((v, p) => v + (p.instrumentId === instrumentId && mine(p.book) ? p.side * p.qty : 0), 0);
  const lowFirst = net ? net > 0 : bar.open - bar.low <= bar.high - bar.open;
  let price = bar.open;
  at(price);
  for (const end of lowFirst ? [bar.low, bar.high, bar.close] : [bar.high, bar.low, bar.close]) {
    const dir = Math.sign(end - price);
    while (dir) {
      const next = triggers(state, open, instrumentId, cfg, mine).filter((v) => (v - price) * dir > 0 && (end - v) * dir >= 0);
      if (!next.length) break;
      price = dir > 0 ? Math.min(...next) : Math.max(...next);
      at(price);
    }
    if (price !== end) at((price = end));
  }
  return { state, entries, orders: [...changed.values()] };
}

/** Funding owed for payment times the ledger has none for yet. `priceAt` gives the market price at that time. */
export function fundingDue(account: Account, ledger: Entry[], instrumentId: string, label: string, points: SeriesPoint[], priceAt: (time: number) => number | undefined): Funding[] {
  const have = new Set(ledger.map((e) => e.id));
  const out: Funding[] = [];
  let s = account.base;
  let i = 0;
  for (const pt of [...points].sort((a, b) => a.time - b.time)) {
    if (pt.time <= account.through) continue;
    while (i < ledger.length && ledger[i].time < pt.time) s = apply(s, ledger[i++]);
    const price = priceAt(pt.time);
    if (!price || !Number.isFinite(pt.value)) continue;
    for (const p of Object.values(s.positions)) {
      const id = `${p.id}:funding:${pt.time}`;
      if (p.instrumentId !== instrumentId || have.has(id)) continue;
      out.push({ kind: "funding", id, time: pt.time, book: p.book, instrumentId, label, rate: pt.value, amount: -p.side * p.qty * price * pt.value });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the account

export interface Account {
  id: string;
  start: number;
  startedAt: number;
  /** Entries up to `through` have been added up here to keep the ledger short. */
  base: State;
  through: number;
}
export const newAccount = (id: string, start: number, now: number): Account => ({ id, start, startedAt: now, base: emptyState(start), through: 0 });

const MAX_LEDGER = 1200;
const KEEP_LEDGER = 800;
export const MAX_ORDERS = 50;
const KEEP_ORDER_MS = 7 * 864e5;

export const byTime = (a: { time: number; id: string }, b: { time: number; id: string }) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Fold the oldest entries into the account once the ledger gets long. */
export function compact(account: Account, ledger: Entry[], max = MAX_LEDGER, keep = KEEP_LEDGER): { account: Account; ledger: Entry[] } {
  if (ledger.length <= max) return { account, ledger };
  let cut = ledger.length - keep;
  while (cut < ledger.length && ledger[cut].time === ledger[cut - 1].time) cut++;
  const base = ledger.slice(0, cut).reduce(apply, account.base);
  return { account: { ...account, base: { ...base, trades: [] }, through: ledger[cut - 1].time }, ledger: ledger.slice(cut) };
}

/** Add entries, ignoring ones already there and ones older than what has been added up. */
export function addEntries(account: Account, ledger: Entry[], entries: Entry[]): Entry[] {
  const have = new Set(ledger.map((e) => e.id));
  const fresh = entries.filter((e) => !have.has(e.id) && e.time > account.through);
  return fresh.length ? [...ledger, ...fresh].sort(byTime) : ledger;
}

/** The same account seen on two devices. Resetting starts a new account, which replaces the old one. */
export function mergeAccounts(a: { account: Account | null; ledger: Entry[] }, b: typeof a): typeof a {
  if (!a.account || !b.account) return a.account ? a : b;
  if (a.account.id !== b.account.id) {
    const later = a.account.startedAt - b.account.startedAt || (a.account.id < b.account.id ? -1 : 1);
    return later > 0 ? a : b;
  }
  const account = a.account.through >= b.account.through ? a.account : b.account;
  const byId = new Map<string, Entry>();
  for (const e of [...a.ledger, ...b.ledger]) {
    if (e.time <= account.through) continue;
    const had = byId.get(e.id);
    // Two devices can record the same event moments apart. Both must pick the same one.
    if (!had || e.time < had.time || (e.time === had.time && JSON.stringify(e) < JSON.stringify(had))) byId.set(e.id, e);
  }
  return { account, ledger: [...byId.values()].sort(byTime) };
}

export function mergeOrders(a: Order[], b: Order[], now: number): Order[] {
  const byId = new Map(a.map((o) => [o.id, o]));
  for (const o of b) {
    const had = byId.get(o.id);
    if (!had || o.updatedAt > had.updatedAt || (o.updatedAt === had.updatedAt && had.status === "open")) byId.set(o.id, o);
  }
  return [...byId.values()]
    .filter((o) => o.status === "open" || now - o.updatedAt < KEEP_ORDER_MS)
    .sort((x, y) => y.createdAt - x.createdAt || (x.id < y.id ? -1 : 1));
}

/** One line of the transaction list. */
export interface Row {
  entry: Fill | Funding;
  qty: number;
  /** Profit or loss of what this closed, before its fee. Undefined when nothing was closed. */
  pnl?: number;
  fee: number;
  /** Balance afterwards. */
  cash: number;
}

export function rowsOf(account: Account, ledger: Entry[]): Row[] {
  const out: Row[] = [];
  let s = account.base;
  for (const entry of ledger) {
    const next = apply(s, entry);
    if (next !== s && entry.kind !== "levels") {
      const was = totalsOf(s, entry.book), is = totalsOf(next, entry.book);
      const fee = is.fees - was.fees;
      const key = keyOf(entry.book, entry.instrumentId);
      const closed = entry.kind === "fill" && s.positions[key] && s.positions[key].side !== entry.side;
      out.push({
        entry, fee, cash: next.cash,
        qty: entry.kind === "fill" ? (is.volume - was.volume) / entry.price : 0,
        pnl: entry.kind === "funding" ? entry.amount : closed ? is.pnl - was.pnl + fee : undefined,
      });
    }
    s = next;
  }
  return out;
}

// ---------------------------------------------------------------- reading saved data

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const num = (...v: unknown[]) => v.every((x) => typeof x === "number" && Number.isFinite(x));
const str = (...v: unknown[]) => v.every((x) => typeof x === "string" && x.length <= 200);
const optional = (...v: unknown[]) => v.every((x) => x === undefined || num(x));
const isSide = (v: unknown): v is Side => v === 1 || v === -1;

export const clampTo = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

export function parseConfig(v: unknown): Config {
  const out = { ...DEFAULT_CONFIG };
  if (!isObj(v)) return out;
  for (const k of ["takerFee", "makerFee", "slippage", "maintenance", "leverage"] as const) if (num(v[k])) out[k] = clampTo(v[k] as number, BOUNDS[k]);
  for (const k of ["funding", "notify", "onChart"] as const) if (typeof v[k] === "boolean") out[k] = v[k];
  if (num(v.updatedAt)) out.updatedAt = v.updatedAt as number;
  return out;
}

export function isEntry(e: unknown): e is Entry {
  if (!isObj(e) || !str(e.id, e.book, e.instrumentId, e.label) || !num(e.time)) return false;
  if (e.kind === "funding") return num(e.rate, e.amount);
  if (e.kind === "levels") return optional(e.sl, e.tp);
  return (
    e.kind === "fill" && isSide(e.side) && num(e.qty, e.price, e.ref, e.fee, e.leverage) && optional(e.sl, e.tp) &&
    (e.qty as number) > 0 && (e.price as number) > 0 && (e.leverage as number) >= 1 && Object.hasOwn(WHY, e.why as string)
  );
}

export function isOrder(o: unknown): o is Order {
  return (
    isObj(o) && str(o.id, o.instrumentId, o.label) && isSide(o.side) && ["limit", "stop"].includes(o.type as string) &&
    ["open", "filled", "cancelled"].includes(o.status as string) && num(o.price, o.qty, o.leverage, o.createdAt, o.updatedAt) &&
    optional(o.sl, o.tp) && (o.price as number) > 0 && (o.qty as number) > 0 && (o.leverage as number) >= 1
  );
}

const isPosition = (p: unknown) =>
  isObj(p) && str(p.id, p.book, p.instrumentId, p.label) && isSide(p.side) && num(p.qty, p.entry, p.margin, p.openedAt, p.peak, p.banked) &&
  optional(p.sl, p.tp) && (p.qty as number) > 0 && (p.entry as number) > 0 && (p.margin as number) > 0;

export function parseAccount(v: unknown): Account | null {
  if (!isObj(v) || !str(v.id) || !num(v.start, v.startedAt, v.through) || !isObj(v.base)) return null;
  const b = v.base;
  if (!num(b.cash) || !isObj(b.positions) || !isObj(b.books) || !Object.values(b.positions).every(isPosition)) return null;
  if (!Object.values(b.books).every((t) => isObj(t) && Object.keys(ZERO).every((k) => num(t[k])))) return null;
  return { ...(v as unknown as Account), base: { ...(b as unknown as State), trades: [] } };
}
