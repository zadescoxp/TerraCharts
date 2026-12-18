import { lazy } from "react";
import { ListChecks, Star } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerCommand } from "@/core/commands";
import { openPanel, useWorkspace } from "@/core/workspace";
import type { MarketWatchParams } from "./MarketWatchPanel";
import { getFavs, setFavs } from "./shared";

registerPanel<MarketWatchParams>({
  id: "market-watch",
  title: "Market Watch",
  category: "market",
  icon: ListChecks,
  description: "Watchlist and top movers across venues with live prices and sparklines. Click a row to load it in linked panels.",
  component: lazy(() => import("./MarketWatchPanel")),
  defaultParams: { channel: "terra", tab: "watchlist" },
  keywords: ["watchlist", "favourites", "favorites", "tickers", "quotes", "prices"],
});

registerCommand({
  id: "market-watch.stocks",
  group: "Panels",
  title: "Market Watch: US stock perps",
  icon: ListChecks,
  keywords: ["nvda", "tsla", "equities", "stocks", "pre-ipo"],
  run: () => openPanel("market-watch", { tab: "stocks" }, { title: "Stock perps" }),
});

registerCommand({
  id: "market-watch.fav-current",
  group: "General",
  title: "Add current market to watchlist",
  icon: Star,
  keywords: ["favourite", "favorite", "star", "watch"],
  run: () => {
    const id = useWorkspace.getState().channels.terra;
    const f = getFavs();
    if (!f.includes(id)) setFavs([...f, id]);
  },
});
