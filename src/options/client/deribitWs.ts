"use client";

/**
 * One shared Deribit public WebSocket for the browser (live DVOL, option
 * trade prints). Reconnects with backoff and re-subscribes; channels are
 * ref-counted across panels.
 */
type Handler = (data: unknown) => void;

const URL = "wss://www.deribit.com/ws/api/v2";
const handlers = new Map<string, Set<Handler>>();
let ws: WebSocket | null = null;
let backoff = 1000;
let msgId = 1;
let heartbeat: ReturnType<typeof setInterval> | null = null;

function send(method: string, params: Record<string, unknown>) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ jsonrpc: "2.0", id: msgId++, method, params }));
}

function connect() {
  if (ws || typeof WebSocket === "undefined") return;
  const sock = new WebSocket(URL);
  ws = sock;
  sock.onopen = () => {
    backoff = 1000;
    if (handlers.size) send("public/subscribe", { channels: [...handlers.keys()] });
    heartbeat = setInterval(() => send("public/test", {}), 25_000);
  };
  sock.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data as string);
      if (m.method === "subscription") handlers.get(m.params.channel)?.forEach((h) => h(m.params.data));
    } catch {
      /* ignore */
    }
  };
  sock.onclose = () => {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    ws = null;
    if (handlers.size) setTimeout(connect, (backoff = Math.min(backoff * 2, 30_000)));
  };
  sock.onerror = () => sock.close();
}

export function subscribeDeribit(channel: string, h: Handler) {
  let set = handlers.get(channel);
  const isNew = !set;
  if (!set) handlers.set(channel, (set = new Set()));
  set.add(h);
  if (!ws) connect();
  else if (isNew) send("public/subscribe", { channels: [channel] });
  return () => {
    const s = handlers.get(channel);
    if (!s) return;
    s.delete(h);
    if (!s.size) {
      handlers.delete(channel);
      send("public/unsubscribe", { channels: [channel] });
      if (!handlers.size) ws?.close();
    }
  };
}
