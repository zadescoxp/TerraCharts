import { lazy } from "react";
import { CandlestickChart } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerChartCommands } from "@/charting/commands";
import type { ChartParams } from "./types";

registerPanel<ChartParams>({
  id: "chart",
  title: "Chart",
  category: "charts",
  icon: CandlestickChart,
  description: "Pro chart: drawing tools, 40+ indicators incl. backfilled OI / funding / CVD, compare, Heikin Ashi.",
  component: lazy(() => import("./ChartPanel")),
  defaultParams: { channel: "terra", resolution: "1h" },
  keywords: ["candles", "price", "tradingview", "kline", "indicators", "drawing"],
});

registerChartCommands();
