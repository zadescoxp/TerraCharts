import { lazy } from "react";
import { CandlestickChart } from "lucide-react";
import { registerPanel } from "@/core/panels";
import type { ChartParams } from "./ChartPanel";

registerPanel<ChartParams>({
  id: "chart",
  title: "Chart",
  category: "charts",
  icon: CandlestickChart,
  description: "Candlestick chart with drawing tools and indicators, backfilled from the venue.",
  component: lazy(() => import("./ChartPanel")),
  defaultParams: { channel: "terra", resolution: "1h" },
  keywords: ["candles", "price", "tradingview", "kline"],
});
