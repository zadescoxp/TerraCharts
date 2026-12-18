import { lazy } from "react";
import { ScanSearch } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerCommand } from "@/core/commands";
import { openPanel } from "@/core/workspace";
import type { ScreenerParams } from "./ScreenerPanel";

registerPanel<ScreenerParams>({
  id: "screener",
  title: "Screener",
  category: "futures",
  icon: ScanSearch,
  description: "Every perp and dated future across venues: price, 24h change, volume, OI, funding and basis, with filters.",
  component: lazy(() => import("./ScreenerPanel")),
  defaultParams: { channel: "terra", kind: "perp", assetClass: "all" },
  keywords: ["scanner", "table", "all markets", "perps", "volume", "open interest", "funding"],
});

const preset = (id: string, title: string, p: ScreenerParams, keywords: string[]) =>
  registerCommand({ id: `screener.${id}`, group: "Panels", title, icon: ScanSearch, keywords, run: () => openPanel("screener", p as Record<string, unknown>, { title: p.assetClass === "us-stock" ? "Stock perps" : undefined }) });

preset("stocks", "Screener: US stock & pre-IPO perps", { assetClass: "us-stock", kind: "perp" }, ["nvda", "tsla", "equities", "stocks"]);
preset("funding", "Screener: highest funding", { kind: "perp", minVol: 1e6, sort: { key: "funding", dir: -1 } }, ["funding", "carry"]);
preset("movers", "Screener: top movers 24h", { kind: "perp", minVol: 1e6, sort: { key: "chg", dir: -1 } }, ["gainers", "movers", "pumps"]);
preset("dated", "Screener: dated futures", { kind: "future" }, ["expiry", "quarterly", "delivery"]);
