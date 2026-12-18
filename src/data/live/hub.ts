"use client";

import type { Candle, Instrument, MarketTicker, Resolution, Venue } from "@/core/types";
import { ADAPTERS } from "./adapters";

/**
 * Shared, multiplexed venue WebSockets for the whole page.
 *
 * - One socket per venue endpoint (OKX and Gate have two), opened lazily and
 *   closed after a short idle period once nothing is subscribed.
 * - Subscriptions are ref-counted by topic: ten panels watching BTC 1h share
 *   one venue subscription. The last unsubscribe is deferred briefly, so a
 *   panel re-render or resolution flip does not churn the socket.
 * - Reconnects with jittered exponential backoff and resubscribes every live
 *   topic; a watchdog reconnects a socket that stays silent while it has topics.
 * - App-level heartbeats per venue (Binance pings at protocol level).
 */

/** `gap`: the socket dropped and is back, so updates may have been missed. */
export type LiveEvent = { kline?: Candle; ticker?: Partial<MarketTicker>; gap?: true };
export type LiveHandler = (e: LiveEvent) => void;
export type TopicType = "kline" | "ticker";

export interface TopicSpec {
  /** Unique within the adapter, used to route parsed messages. */
  key: string;
  /** Endpoint name in the adapter (e.g. "public", "business"). */
  endpoint: string;
  /** Adapter-specific subscription arguments for this topic. */
  args: unknown[];
}

export interface ParsedMessage {
  key: string;
  kline?: Candle;
  ticker?: Partial<MarketTicker>;
}

export interface VenueAdapter {
  endpoints: Record<string, string>;
  topic(inst: Instrument, type: TopicType, res?: Resolution): TopicSpec | null;
  subscribe(args: unknown[]): string[];
  unsubscribe(args: unknown[]): string[];
  ping?: { msg: () => string; everyMs: number };
  /** Max args per subscribe message. */
  batch?: number;
  parse(msg: any, raw: string): ParsedMessage[];
}

export type ConnStatus = "idle" | "connecting" | "open" | "closed";

const IDLE_CLOSE_MS = 15_000;
const UNSUB_GRACE_MS = 2_500;
const SILENT_RECONNECT_MS = 45_000;
const SILENT_START_MS = 15_000;

interface Topic {
  spec: TopicSpec;
  handlers: Set<LiveHandler>;
  unsubTimer?: ReturnType<typeof setTimeout>;
}

class Connection {
  private ws: WebSocket | null = null;
  private topics = new Map<string, Topic>();
  private retry = 0;
  private dropped = false;
  private pingTimer?: ReturnType<typeof setInterval>;
  private watchdog?: ReturnType<typeof setInterval>;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private lastMsg = 0;
  /** When this socket opened, and whether it has delivered any market data since. */
  private openedAt = 0;
  private delivered = false;
  status: ConnStatus = "idle";

  constructor(
    readonly id: string,
    private url: string,
    private adapter: VenueAdapter,
  ) {}

  add(spec: TopicSpec, handler: LiveHandler) {
    clearTimeout(this.idleTimer);
    let t = this.topics.get(spec.key);
    if (t) {
      clearTimeout(t.unsubTimer);
      t.unsubTimer = undefined;
      t.handlers.add(handler);
    } else {
      t = { spec, handlers: new Set([handler]) };
      this.topics.set(spec.key, t);
      if (this.ws?.readyState === WebSocket.OPEN) this.send(this.adapter.subscribe(spec.args));
    }
    this.ensure();
    return () => this.remove(spec.key, handler);
  }

  private remove(key: string, handler: LiveHandler) {
    const t = this.topics.get(key);
    if (!t) return;
    t.handlers.delete(handler);
    if (t.handlers.size || t.unsubTimer) return;
    t.unsubTimer = setTimeout(() => {
      if (t.handlers.size) return;
      this.topics.delete(key);
      if (this.ws?.readyState === WebSocket.OPEN) this.send(this.adapter.unsubscribe(t.spec.args));
      if (!this.topics.size) this.idleTimer = setTimeout(() => this.shutdown(), IDLE_CLOSE_MS);
    }, UNSUB_GRACE_MS);
  }

  private ensure() {
    if (this.ws || this.reconnectTimer) return;
    this.connect();
  }

  private connect() {
    this.reconnectTimer = undefined;
    if (!this.topics.size) return;
    this.status = "connecting";
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.status = "open";
      this.lastMsg = this.openedAt = Date.now();
      this.delivered = false;
      const args = [...this.topics.values()].flatMap((t) => t.spec.args);
      const n = this.adapter.batch ?? 50;
      for (let i = 0; i < args.length; i += n) this.send(this.adapter.subscribe(args.slice(i, i + n)));
      const ping = this.adapter.ping;
      if (ping) this.pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(ping.msg()), ping.everyMs);
      if (this.dropped) {
        this.dropped = false;
        for (const t of this.topics.values()) for (const h of t.handlers) h({ gap: true });
      }
      this.watchdog = setInterval(() => {
        if (this.topics.size && Date.now() - this.lastMsg > SILENT_RECONNECT_MS) ws.close();
      }, 10_000);
    };
    ws.onmessage = (ev) => {
      this.lastMsg = Date.now();
      const raw = typeof ev.data === "string" ? ev.data : "";
      let msg: unknown = null;
      try {
        msg = JSON.parse(raw);
      } catch {
        return; // "pong" etc.
      }
      let parsed: ParsedMessage[];
      try {
        parsed = this.adapter.parse(msg, raw);
      } catch {
        return;
      }
      if (parsed.length) this.delivered = true;
      for (const p of parsed) {
        const t = this.topics.get(p.key);
        if (!t) continue;
        for (const h of t.handlers) {
          try {
            h(p);
          } catch (e) {
            console.error("[live] handler", e);
          }
        }
      }
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      clearInterval(this.watchdog);
      if (this.ws === ws) this.ws = null;
      if (this.status === "open") this.dropped = true;
      this.status = "closed";
      if (!this.topics.size) return;
      const delay = Math.min(20_000, 500 * 2 ** this.retry++) * (0.75 + Math.random() * 0.5);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => ws.close();
  }

  private send(msgs: string[]) {
    for (const m of msgs) this.ws?.send(m);
  }

  private shutdown() {
    if (this.topics.size) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    const ws = this.ws;
    this.ws = null;
    this.status = "idle";
    ws?.close();
  }

  /** Connected and subscribed, but nothing arrives: a moved or blocked feed. */
  get silent() {
    return this.status === "open" && !this.delivered && Date.now() - this.openedAt > SILENT_START_MS;
  }

  get receiving() {
    return this.status === "open" && this.delivered;
  }

  get topicCount() {
    return this.topics.size;
  }

  get topicKeys() {
    return [...this.topics.keys()];
  }
}

const conns = new Map<string, Connection>();

/** Subscribe to a live topic on the instrument's venue. Returns an unsubscribe function (no-op if unsupported). */
export function subscribeTopic(inst: Instrument, type: TopicType, handler: LiveHandler, res?: Resolution): () => void {
  if (typeof window === "undefined") return () => {};
  const adapter = ADAPTERS[inst.venue as Venue];
  const spec = adapter?.topic(inst, type, res);
  if (!adapter || !spec) return () => {};
  const id = `${inst.venue}|${spec.endpoint}`;
  let c = conns.get(id);
  if (!c) {
    c = new Connection(id, adapter.endpoints[spec.endpoint], adapter);
    conns.set(id, c);
  }
  return c.add(spec, handler);
}

/** Whether the venue can stream this topic natively. */
export function canStream(inst: Instrument, type: TopicType, res?: Resolution) {
  return !!ADAPTERS[inst.venue as Venue]?.topic(inst, type, res);
}

/** Debug / status bar: open connections and their topic counts. */
export function liveStats() {
  return [...conns.values()].map((c) => ({ id: c.id, status: c.status, silent: c.silent, receiving: c.receiving, topics: c.topicCount, keys: c.topicKeys }));
}

// Debug handle: `__terraLive()` in the console lists sockets and topic counts.
if (typeof window !== "undefined") (window as unknown as { __terraLive: typeof liveStats }).__terraLive = liveStats;
