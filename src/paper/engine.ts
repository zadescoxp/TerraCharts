"use client";

import { chime } from "@/alerts/engine";
import { resolutionFor } from "@/alerts/logic";
import { useEntitlements } from "@/core/entitlements";
import { getSettings } from "@/core/settings";
import { RESOLUTION_MS, type Candle, type Instrument } from "@/core/types";
import { useWorkspace } from "@/core/workspace";
import { subscribeTicker } from "@/data/live/tickers";
import { act, play, signals, warmup, type Algo } from "./algos";
import { fetchBars, fetchFunding } from "./history";
import { fundingDue, keyOf, tick, trade, walk, type Entry, type Order, type Side } from "./logic";
import { commit, getAlgos, getConfig, getPaper, noteAlgo, stateOf, subscribePaper } from "./store";
import { entryText } from "./text";

/**
 * Runs paper trading while the terminal is open: stops, targets, resting
 * orders, funding and algos. One tab does the work (Web Lock); the others show
 * the result through shared storage. Time spent closed or asleep is replayed
 * from candles before live prices count again.
 */
const BEAT_MS = 2_000;
const SAVE_MS = 20_000;
const GAP_MS = 90_000;
const FUNDING_MS = 5 * 60_000;
const HOUR = RESOLUTION_MS["1h"];
/** Candles replayed at most, per market. */
const MAX_MISSED = 10_000;

const seenKey = () => {
  const id = useEntitlements.getState().user?.id;
  return id ? `terra:paper:seen:${id}` : "terra:paper:seen";
};
const instrument = (id: string) => useWorkspace.getState().instruments[id];
const running = () => (getPaper().account ? getAlgos().filter((a) => a.status === "running") : []);
const openOrders = () => getPaper().orders.filter((o) => o.status === "open");
const positions = () => Object.values(stateOf(getPaper()).positions);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Last time anything happened to a book's position in a market. */
function touched(book: string, instrumentId?: string): number {
  const { account, ledger } = getPaper();
  for (let i = ledger.length - 1; i >= 0; i--) if (ledger[i].book === book && (!instrumentId || ledger[i].instrumentId === instrumentId)) return ledger[i].time;
  return account?.through ?? 0;
}

export function startPaper(): () => void {
  const stop = new AbortController();
  const run = () =>
    new Promise<void>((release) => {
      const end = watch();
      stop.signal.addEventListener("abort", () => (end(), release()));
    });
  if (navigator.locks) void navigator.locks.request("terra-paper", { signal: stop.signal }, run).catch(() => {});
  else void run();
  return () => stop.abort();
}

function watch(): () => void {
  let stopped = false;
  let started = false;
  /** Live prices are ignored until time spent away has been replayed. */
  let ready = false;
  let beatAt = Date.now();
  let savedAt = 0;
  let fundedAt = 0;
  let again = false;
  const key = seenKey();
  /** Everything up to here is dealt with. 0 on a device that never ran this. */
  let seen = Number(localStorage.getItem(key)) || 0;
  let fundingFrom = seen;
  const subs = new Map<string, () => void>();
  /** Opening time of the last candle each algo acted on. */
  const cursors = new Map<string, number>();
  const retryAt = new Map<string, number>();
  const busy = new Set<string>();
  const known = new Set<string>();
  /** Made on another device and synced here after the start, so `seen` says nothing about them. */
  const late = new Set<string>();
  const seenOf = (id: string) => (late.has(id) ? 0 : seen);

  const save = (entries: Entry[], orders: Order[] = []) => {
    const had = new Set(getPaper().ledger.map((e) => e.id));
    commit(entries, orders);
    const news = entries.filter((e) => !had.has(e.id) && e.kind === "fill");
    if (news.length) announce(news);
  };

  const onPrice = (id: string, price: number | undefined) => {
    if (!ready || !price || stopped) return;
    const inst = instrument(id);
    if (inst?.expiry && inst.expiry <= Date.now()) return;
    const r = tick(stateOf(getPaper()), openOrders(), id, price, Math.max(Date.now(), (getPaper().ledger.at(-1)?.time ?? 0) + 1), getConfig());
    save(r.entries, r.orders);
  };

  const sync = () => {
    const items = [...positions().map((p) => [p.id, p.openedAt] as const), ...openOrders().map((o) => [o.id, o.createdAt] as const), ...running().map((a) => [a.id, a.startedAt] as const)];
    for (const [id, since] of items) {
      if (started && !known.has(id) && Date.now() - since > GAP_MS) (late.add(id), (again = true));
      known.add(id);
    }
    const want = new Set([...positions(), ...openOrders()].map((x) => x.instrumentId));
    for (const [id, off] of subs) if (!want.has(id)) (off(), subs.delete(id));
    for (const id of want) {
      const inst = instrument(id);
      if (!subs.has(id) && inst) subs.set(id, subscribeTicker(inst, (t) => onPrice(id, t.last)));
    }
  };

  /** Act on candles that closed since the last look. `away` also replays the prices inside them. */
  const runAlgo = async (id: string, away: boolean) => {
    const algo = running().find((a) => a.id === id);
    const inst = algo && instrument(algo.instrumentId);
    if (!algo || !inst || busy.has(id)) return;
    const ms = RESOLUTION_MS[algo.resolution];
    const now = Date.now();
    const from = Math.max(cursors.get(id) ?? Math.max(seenOf(id), touched(id)), algo.startedAt);
    const bar = Math.floor(from / ms) * ms;
    if (!away && (now < bar + ms || now < (retryAt.get(id) ?? 0))) return;
    busy.add(id);
    try {
      const missed = Math.ceil((now - bar) / ms) + 1;
      const bars = await fetchBars(inst.id, algo.resolution, warmup(algo) + Math.min(missed, MAX_MISSED));
      const current = running().find((a) => a.id === id);
      if (stopped || !current || current.startedAt !== algo.startedAt || !bars.length) return;
      if (missed > MAX_MISSED) noteAlgo(id, { time: now, text: "TerraCharts was closed for too long to replay all of it" });
      follow(current, inst, bars, from, away);
      // The next candle can be a moment late, and quiet markets skip some.
      retryAt.set(id, Date.now() + Math.min(30_000, Math.max(4_000, ms / 10)));
    } catch {
      retryAt.set(id, Date.now() + 15_000);
      if (away) throw new Error("no history");
    } finally {
      busy.delete(id);
    }
  };

  const follow = (algo: Algo, inst: Instrument, bars: Candle[], from: number, away: boolean) => {
    const ms = RESOLUTION_MS[algo.resolution];
    const cfg = getConfig();
    const step = inst.linear ? inst.stepSize : 0;
    const sig = signals(algo, bars);
    let state = stateOf(getPaper());
    let last = touched(algo.id);
    const entries: Entry[] = [];
    let problem: Algo["note"];
    for (let i = 1; i < bars.length; i++) {
      const fresh = bars[i].time > from;
      if (!fresh && !(away && bars[i].time + ms > from)) continue;
      const r = away
        ? play(algo, bars, i, sig, state, cfg, step, fresh)
        : act(algo, sig.buy[i - 1], sig.sell[i - 1], state, bars[i], cfg, step);
      state = r.state;
      // A stop can go off between the open and now. What follows it must come later.
      for (const e of r.entries) entries.push({ ...e, time: (last = Math.max(e.time, last + 1)) });
      if (r.problem) problem = { time: bars[i].time, text: r.problem };
      cursors.set(algo.id, Math.max(cursors.get(algo.id) ?? 0, bars[i].time));
    }
    save(entries);
    if (problem) noteAlgo(algo.id, problem);
  };

  /** Prices missed by trades made by hand and by paused algos. */
  const replay = async (instrumentId: string) => {
    const now = Date.now();
    const live = new Set(running().map((a) => a.id));
    const held = positions().filter((p) => p.instrumentId === instrumentId && !live.has(p.book));
    const orders = openOrders().filter((o) => o.instrumentId === instrumentId);
    if (!held.length && !orders.length) return;
    const from = Math.min(
      ...held.map((p) => Math.max(seenOf(p.id), touched(p.book, instrumentId))), ...orders.map((o) => Math.max(seenOf(o.id), o.createdAt)),
    );
    const res = resolutionFor(now - from);
    const ms = RESOLUTION_MS[res];
    const bars = await fetchBars(instrumentId, res, Math.min(MAX_MISSED, Math.ceil((now - from) / ms) + 2));
    if (stopped) return;
    let state = stateOf(getPaper());
    let open = openOrders().filter((o) => o.instrumentId === instrumentId);
    const at = new Map(held.map((p) => [p.book, touched(p.book, instrumentId)]));
    const entries: Entry[] = [];
    const changed: Order[] = [];
    for (const bar of bars) {
      if (bar.time + ms <= from) continue;
      // A candle that was under way when a trade was made says nothing certain about it.
      const r = walk(state, open.filter((o) => o.createdAt <= bar.time), instrumentId, bar, getConfig(), (book) => !live.has(book) && (at.get(book) ?? 0) <= bar.time);
      state = r.state;
      entries.push(...r.entries);
      changed.push(...r.orders);
      const done = new Set(r.orders.map((o) => o.id));
      if (done.size) open = open.filter((o) => !done.has(o.id));
    }
    save(entries, changed);
  };

  const chargeFunding = async () => {
    fundedAt = Date.now();
    const now = fundedAt;
    const { ledger } = getPaper();
    const from = fundingFrom && fundingFrom - 2 * HOUR; // payments show up a little late
    const ids = new Set([...positions(), ...ledger.filter((e) => e.kind === "fill" && e.time > from)].map((x) => x.instrumentId).filter((id) => id.split(":")[1] === "perp"));
    if (getConfig().funding)
      for (const id of ids) {
        const first = Math.min(...positions().filter((p) => p.instrumentId === id).map((p) => p.openedAt), ...ledger.filter((e) => e.instrumentId === id).map((e) => e.time));
        const start = Math.max(from, first);
        const [points, bars] = await Promise.all([fetchFunding(id, start, now), fetchBars(id, "1h", Math.min(5000, Math.ceil((now - start) / HOUR) + 2))]);
        const { account, ledger: current } = getPaper();
        if (stopped || !account) return;
        const label = current.find((e) => e.instrumentId === id)?.label ?? positions().find((p) => p.instrumentId === id)?.label ?? id;
        save(fundingDue(account, current, id, label, points, (t) => bars.findLast((b) => b.time <= t && t < b.time + HOUR)?.open));
      }
    fundingFrom = now;
  };

  /** Dated contracts end at their last traded price. */
  const settle = async () => {
    const now = Date.now();
    const over = (id: string) => (instrument(id)?.expiry ?? Infinity) <= now;
    save([], openOrders().filter((o) => over(o.instrumentId)).map((o) => ({ ...o, status: "cancelled", note: "Contract expired", updatedAt: now })));
    for (const p of positions().filter((x) => over(x.instrumentId))) {
      if (busy.has(p.id) || now < (retryAt.get(p.id) ?? 0)) continue;
      busy.add(p.id);
      retryAt.set(p.id, now + 60_000);
      const expiry = instrument(p.instrumentId)!.expiry!;
      const [last] = await fetchBars(p.instrumentId, "1m", 1, expiry).catch(() => []);
      busy.delete(p.id);
      const held = stateOf(getPaper()).positions[keyOf(p.book, p.instrumentId)];
      if (stopped || !last || held?.id !== p.id) continue;
      const r = trade(stateOf(getPaper()), {
        id: `${p.id}:exit`, time: Math.max(expiry, touched(p.book, p.instrumentId) + 1), book: p.book, instrumentId: p.instrumentId, label: p.label,
        side: -held.side as Side, qty: held.qty, leverage: 1, reduce: true, ref: last.close, maker: true, why: "expiry",
      }, getConfig());
      if (r) save([r.fill]);
    }
  };

  const tried = async (job: () => Promise<void>) => {
    for (const pause of [0, 2_000, 6_000]) {
      await wait(pause);
      if (stopped) return;
      try {
        return await job();
      } catch {} // no history right now; after a few tries live prices still count
    }
  };

  const catchUp = async () => {
    ready = again = false;
    const markets = new Set([...positions(), ...openOrders()].map((x) => x.instrumentId));
    await Promise.all([...markets].map((id) => tried(() => replay(id))));
    // An algo needs its market's details, which load at about the same time as this starts.
    for (let i = 0; i < 20 && !stopped && running().some((a) => !instrument(a.instrumentId)); i++) await wait(500);
    for (const a of running()) await tried(() => runAlgo(a.id, true));
    if (stopped) return;
    ready = true;
    await chargeFunding().catch(() => {});
  };

  const beat = () => {
    const now = Date.now();
    if (ready && now - beatAt > GAP_MS) {
      seen = beatAt; // the device slept
      void catchUp();
    } else if (ready && again) void catchUp();
    beatAt = now;
    if (!ready) return;
    for (const a of running()) void runAlgo(a.id, false);
    void settle();
    if (now - fundedAt > FUNDING_MS) void chargeFunding().catch(() => {});
    if (now - savedAt < SAVE_MS) return;
    savedAt = now;
    // An algo that still has a candle to look at holds the mark back.
    seen = Math.min(now, ...running().map((a) => {
      const from = Math.max(cursors.get(a.id) ?? seenOf(a.id), a.startedAt);
      return now >= (Math.floor(from / RESOLUTION_MS[a.resolution]) + 1) * RESOLUTION_MS[a.resolution] ? from : now;
    }));
    try {
      localStorage.setItem(key, String(seen));
    } catch {}
  };

  sync();
  started = true;
  void catchUp();
  const timer = setInterval(beat, BEAT_MS);
  const offs = [subscribePaper(sync), useWorkspace.subscribe((s, p) => s.instruments !== p.instruments && sync())];
  return () => {
    stopped = true;
    clearInterval(timer);
    for (const off of [...offs, ...subs.values()]) off();
  };
}

/** Sound and desktop notice, following the alert settings. Every tab shows its own message. */
function announce(entries: Entry[]) {
  if (!getConfig().notify) return;
  const s = getSettings();
  if (s.alertSound) chime(s.alertVolume / 100);
  if (s.alertDesktop && !document.hasFocus() && "Notification" in window && Notification.permission === "granted") {
    const last = entries[entries.length - 1];
    const n = new Notification(`Paper trade: ${last.label}`, { body: entryText(last), tag: last.id, icon: "/icon.svg" });
    n.onclick = () => (window.focus(), n.close());
  }
}
