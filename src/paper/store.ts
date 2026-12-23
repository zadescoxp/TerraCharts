"use client";

import { gate } from "@/core/entitlements";
import { synced } from "@/core/synced";
import type { Instrument } from "@/core/types";
import { openPanel, useWorkspace, type LinkChannel } from "@/core/workspace";
import { liveStats } from "@/data/live/hub";
import { useTickers } from "@/data/live/tickers";
import { isAlgo, MAX_ALGOS, mergeAlgos, type Algo, type AlgoSetup } from "./algos";
import {
  addEntries, apply, BOUNDS, byTime, clampTo, compact, DEFAULT_CONFIG, emptyState, isEntry, isOrder, keyOf, MAX_ORDERS, mergeAccounts, mergeOrders,
  newAccount, NO_CASH, parseAccount, parseConfig, levelsProblem, trade, waitProblem,
  type Account, type Config, type Entry, type Intent, type Order, type Position, type Side, type State,
} from "./logic";

/** Paper trading data: on this device, and in the person's account when signed in. */
export interface Paper {
  /** Null until the person starts. */
  account: Account | null;
  ledger: Entry[];
  orders: Order[];
}
const EMPTY: Paper = { account: null, ledger: [], orders: [] };

const store = synced<Paper>({
  storage: "terra:paper:v1",
  pref: "paper",
  initial: EMPTY,
  parse: (v) => {
    const raw = v as Partial<Record<keyof Paper, unknown>> | null;
    const account = parseAccount(raw?.account);
    if (!account || !Array.isArray(raw!.ledger) || !Array.isArray(raw!.orders)) return null;
    return { account, ledger: raw!.ledger.filter(isEntry).sort(byTime), orders: raw!.orders.filter(isOrder) };
  },
  merge: (a, b) => ({ ...mergeAccounts(a, b), orders: mergeOrders(a.orders, b.orders, Date.now()) }),
  guest: "if-new",
});
const algoStore = synced<Algo[]>({
  storage: "terra:paper:algos:v1",
  pref: "paper:algos",
  initial: [],
  parse: (v) => (Array.isArray(v) ? v.filter(isAlgo) : null),
  merge: (a, b) => mergeAlgos(a, b, Date.now()),
  guest: "move",
});
const configStore = synced<Config>({
  storage: "terra:paper:settings:v1",
  pref: "paper:settings",
  initial: DEFAULT_CONFIG,
  parse: (v) => (v ? parseConfig(v) : null),
  merge: (a, b) => (b.updatedAt > a.updatedAt ? b : a),
  guest: "if-new",
});

export const getPaper = () => store.use.getState().value;
export const usePaper = () => store.use((s) => s.value);
/** Whose data is showing: a user id, or undefined for a guest. */
export const paperOwner = () => store.use.getState().account;
export const getAlgos = () => algoStore.use.getState().value.filter((a) => !a.deleted);
/** Every algo, removed ones included, so old trades keep their name. */
export const useAllAlgos = () => algoStore.use((s) => s.value);
export const getConfig = () => configStore.use.getState().value;
export const useConfig = () => configStore.use((s) => s.value);
export function setConfig(patch: Partial<Config>) {
  configStore.set((c) => parseConfig({ ...c, ...patch, updatedAt: Date.now() }));
}
export function subscribePaper(fn: () => void) {
  const offs = [store.use, algoStore.use].map((s) => (s as typeof store.use).subscribe((a, b) => a.value !== b.value && fn()));
  return () => offs.forEach((off) => off());
}

/** Balance and positions now. Worked out once for each change of the ledger. */
let memo: { account: Account; ledger: Entry[]; state: State } | undefined;
export function stateOf({ account, ledger }: Pick<Paper, "account" | "ledger">): State {
  if (!account) return NOTHING;
  if (memo?.account !== account || memo.ledger !== ledger) memo = { account, ledger, state: ledger.reduce(apply, account.base) };
  return memo.state;
}
const NOTHING = emptyState(0);

/** A time after everything already in the ledger, so the order of entries is never in doubt. */
const stamp = (p: Paper) => Math.max(Date.now(), (p.ledger.at(-1)?.time ?? 0) + 1, (p.account?.through ?? 0) + 1);

/** Save what the engine or the person did. */
export function commit(entries: Entry[], orders: Order[] = []) {
  if (!entries.length && !orders.length) return;
  const changed = new Map(orders.map((o) => [o.id, o]));
  store.set((p) => {
    if (!p.account) return p;
    const kept = p.orders.map((o) => (o.status === "open" ? (changed.get(o.id) ?? o) : o));
    return { ...compact(p.account, addEntries(p.account, p.ledger, entries)), orders: mergeOrders(kept, [], Date.now()) };
  });
}

// ---------------------------------------------------------------- the account

export function startAccount(start: number) {
  if (!gate("paper-trading")) return;
  const now = Date.now();
  const cash = clampTo(Math.round(start * 100) / 100, BOUNDS.start);
  // Orders and algos belong to the balance they were made for.
  for (const a of getAlgos()) if (a.status === "running") pauseAlgo(a.id);
  store.set((p) => ({
    account: newAccount(crypto.randomUUID(), cash, now),
    ledger: [],
    orders: p.orders.map((o) => (o.status === "open" ? { ...o, status: "cancelled", updatedAt: now } : o)),
  }));
}

// ---------------------------------------------------------------- prices

/** Coin-margined and stablecoin markets are all counted in dollars. Anything else has no dollar value here. */
export const tradable = (i: Instrument | undefined) => !!i && (i.kind === "perp" || i.kind === "future") && /USD/.test(i.quote);

/** The last price, only while the exchange is really sending prices. */
export function livePrice(instrumentId: string): number | undefined {
  const venue = `${instrumentId.split(":")[0]}|`;
  const last = useTickers.getState().byId[instrumentId]?.last;
  return last && last > 0 && liveStats().some((s) => s.id.startsWith(venue) && s.receiving) ? last : undefined;
}
export const NO_PRICE = "There is no live price for this market right now.";

// ---------------------------------------------------------------- trading by hand

export interface Draft {
  inst: Instrument;
  side: Side;
  type: "market" | "limit" | "stop";
  qty: number;
  /** Limit or stop price. */
  price?: number;
  leverage: number;
  reduce?: boolean;
  sl?: number;
  tp?: number;
}

const make = (i: Omit<Intent, "id" | "time" | "label"> & { label: string }): string => {
  const p = getPaper();
  const r = trade(stateOf(p), { ...i, id: crypto.randomUUID(), time: stamp(p) }, getConfig());
  if (!r) return `${NO_CASH}.`;
  commit([r.fill]);
  return "";
};

/** Place an order. Returns what went wrong, or an empty string. */
export function placeOrder(d: Draft): string {
  if (!gate("paper-trading")) return "Sign in first.";
  const p = getPaper();
  const now = livePrice(d.inst.id);
  if (!p.account) return "Start paper trading first.";
  if (!tradable(d.inst)) return "This market is not priced in dollars.";
  if (d.inst.expiry && d.inst.expiry <= Date.now()) return "This contract has expired.";
  if (!now) return NO_PRICE;
  if (!(d.qty > 0)) return "Enter a size.";
  const base = {
    book: "", instrumentId: d.inst.id, label: d.inst.label, side: d.side, qty: d.qty, leverage: d.leverage,
    reduce: d.reduce || undefined, sl: d.reduce ? undefined : d.sl, tp: d.reduce ? undefined : d.tp,
  };
  const position = stateOf(p).positions[keyOf("", d.inst.id)];
  if (d.reduce && (!position || position.side === d.side)) return "There is no position to reduce.";
  if (d.type === "market") return make({ ...base, ref: now, why: "market" });
  if (!d.price || !(d.price > 0)) return "Enter a price.";
  // A limit order the market already reaches trades at once, like any market order.
  if (d.type === "limit" && (now - d.price) * d.side <= 0) return make({ ...base, ref: now, limit: d.price, why: "limit" });
  const wrong = waitProblem(d.side, d.type, d.price, now);
  if (wrong) return wrong;
  if (p.orders.filter((o) => o.status === "open").length >= MAX_ORDERS) return `You have ${MAX_ORDERS} open orders. Cancel one to add another.`;
  const at = Date.now();
  const { book: _, ...rest } = base;
  store.set((v) => ({ ...v, orders: [{ ...rest, id: crypto.randomUUID(), type: d.type as Order["type"], price: d.price!, status: "open", createdAt: at, updatedAt: at }, ...v.orders] }));
  return "";
}

/** Give a waiting order another price. Returns what went wrong, or an empty string. */
export function moveOrder(o: Order, price: number): string {
  const now = livePrice(o.instrumentId);
  if (!now) return NO_PRICE;
  const wrong = waitProblem(o.side, o.type, price, now) || levelsProblem(o.side, price, o.sl, o.tp);
  if (wrong) return wrong;
  store.set((p) => ({ ...p, orders: p.orders.map((x) => (x.id === o.id && x.status === "open" ? { ...x, price, updatedAt: Date.now() } : x)) }));
  return "";
}

export function cancelOrder(id: string) {
  store.set((p) => ({ ...p, orders: p.orders.map((o) => (o.id === id && o.status === "open" ? { ...o, status: "cancelled", updatedAt: Date.now() } : o)) }));
}

/** Close all or part of a position at the market. */
export function closePosition(p: Position, share = 1): string {
  const now = livePrice(p.instrumentId);
  if (!now) return NO_PRICE;
  return make({
    book: p.book, instrumentId: p.instrumentId, label: p.label, side: -p.side as Side, qty: p.qty * share, leverage: 1, reduce: true, ref: now, why: "market",
  });
}

/** Drop a position whose market no longer exists. Without a price, the only honest result is none. */
export function dropPosition(p: Position) {
  make({
    book: p.book, instrumentId: p.instrumentId, label: p.label, side: -p.side as Side, qty: p.qty, leverage: 1, reduce: true, ref: p.entry, maker: true, why: "removed",
  });
}

/** Change the stop and target of a position. With the price now, refuses levels it has already passed. */
export function setLevels(p: Position, sl: number | undefined, tp: number | undefined, now?: number): string {
  // Only what changes is checked: removing one must work even when the other has just been reached.
  const wrong = now ? levelsProblem(p.side, now, sl === p.sl ? undefined : sl, tp === p.tp ? undefined : tp) : "";
  if (wrong) return wrong;
  commit([{ kind: "levels", id: crypto.randomUUID(), time: stamp(getPaper()), book: p.book, instrumentId: p.instrumentId, label: p.label, sl, tp }]);
  return "";
}

// ---------------------------------------------------------------- algos

const patchAlgo = (id: string, p: Partial<Algo>) => algoStore.set((l) => l.map((a) => (a.id === id ? { ...a, ...p, updatedAt: Date.now() } : a)));

export function addAlgo(setup: AlgoSetup): string {
  if (!gate("paper-trading")) return "Sign in first.";
  if (!getPaper().account) return "Start paper trading first.";
  if (getAlgos().length >= MAX_ALGOS) return `You have ${MAX_ALGOS} algos. Delete one to add another.`;
  const now = Date.now();
  algoStore.set((l) => [{ ...setup, name: setup.name.trim().slice(0, 60), id: crypto.randomUUID(), status: "running", startedAt: now, createdAt: now, updatedAt: now }, ...l]);
  return "";
}
export const pauseAlgo = (id: string) => patchAlgo(id, { status: "paused" });
export const resumeAlgo = (id: string) => gate("paper-trading") && patchAlgo(id, { status: "running", startedAt: Date.now(), note: undefined });
export const noteAlgo = (id: string, note: Algo["note"]) => patchAlgo(id, { note });
/** Close what it holds, then delete it. Its past trades stay in the history. */
export function removeAlgo(id: string): string {
  for (const p of Object.values(stateOf(getPaper()).positions)) {
    if (p.book !== id) continue;
    const problem = closePosition(p);
    if (problem) return problem;
  }
  patchAlgo(id, { deleted: true, status: "paused" });
  return "";
}

/** Bring up the paper trading panel under the charts, for a market when one is given. */
export function openPaper(instrumentId?: string, channel: LinkChannel = "terra") {
  if (!gate("paper-trading")) return;
  const { channels, setChannelInstrument } = useWorkspace.getState();
  if (instrumentId && channels[channel] !== instrumentId) setChannelInstrument(channel, instrumentId);
  openPanel("paper", { channel });
}
