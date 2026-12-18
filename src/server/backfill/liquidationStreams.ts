import "server-only";
import { db } from "../db";
import { venueList } from "../venues";
import { liquidationPrint, liquidationStore } from "./liquidationStore";

declare global {
  var __terraLiquidations: boolean | undefined;
}

type Feed = "binance" | "bybit";

function connect(venue: Feed, retry = 1000) {
  const bybit = venue === "bybit";
  const socket = new WebSocket(bybit
    ? "wss://stream.bybit.com/v5/public/linear"
    : "wss://fstream.binance.com/market/stream?streams=!forceOrder@arr");
  let last = Date.now();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const timeout = setTimeout(() => socket.close(), 20000);
  socket.onopen = async () => {
    clearTimeout(timeout);
    if (!bybit) return;
    heartbeat = setInterval(() => {
      if (Date.now() - last > 60000) socket.close();
      else if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op: "ping" }));
    }, 18000);
    try {
      const symbols = (await venueList("bybit")).filter(i => i.kind === "perp").map(i => i.venueSymbol);
      if (!symbols.length) throw new Error("No Bybit instruments");
      for (let i = 0; i < symbols.length && socket.readyState === WebSocket.OPEN; i += 40) {
        const args = symbols.slice(i, i + 40).map(s => "allLiquidation." + s);
        socket.send(JSON.stringify({ op: "subscribe", args }));
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    } catch (error) {
      console.warn("[liquidations] subscription failed", error);
      socket.close();
    }
  };
  socket.onmessage = ({ data }) => {
    last = Date.now();
    try {
      const msg = JSON.parse(String(data));
      if (msg.success === false || msg.error) {
        console.warn("[liquidations]", venue, msg.ret_msg ?? msg.error);
        return;
      }
      retry = 1000;
      if (bybit && msg.topic?.startsWith("allLiquidation.")) {
        const symbol = msg.topic.slice("allLiquidation.".length);
        const prints = [];
        const seen = new Map<string, number>();
        for (const row of msg.data) {
          if (row.s !== symbol) continue;
          const key = [row.T, row.S, row.v, row.p].join(":");
          const ordinal = seen.get(key) ?? 0;
          seen.set(key, ordinal + 1);
          const p = liquidationPrint("bybit", +row.T, row.S, +row.v, +row.p, ordinal);
          if (p) prints.push(p);
        }
        liquidationStore(db()).save("bybit:perp:" + symbol, 0, prints);
      } else if (!bybit && msg.data?.e === "forceOrder") {
        // The all-market feed is sampled. Use executed amount and average fill.
        const row = msg.data.o;
        const p = liquidationPrint("binance", +row.T, row.S, +row.z, +row.ap);
        if (p && !row.s.includes("_")) liquidationStore(db()).save("binance:perp:" + row.s, 0, [p]);
      }
    } catch (error) {
      console.warn("[liquidations]", venue, error);
    }
  };
  socket.onerror = () => socket.close();
  socket.onclose = () => {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    setTimeout(() => connect(venue, Math.min(60000, retry * 2)), retry).unref();
  };
}

export function startLiquidations() {
  if (globalThis.__terraLiquidations) return;
  globalThis.__terraLiquidations = true;
  connect("bybit");
  connect("binance");
}
