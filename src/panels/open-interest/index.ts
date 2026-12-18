import { lazy } from "react";
import { Layers } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerCommand } from "@/core/commands";
import { openPanel } from "@/core/workspace";
import type { OpenInterestParams } from "./OpenInterestPanel";

registerPanel<OpenInterestParams>({
  id: "open-interest",
  title: "Open Interest",
  category: "futures",
  icon: Layers,
  description: "Perp open interest aggregated across venues, backfilled from venue history and updated live.",
  component: lazy(() => import("./OpenInterestPanel")),
  defaultParams: { channel: "terra", res: "1h" },
  keywords: ["oi", "open interest", "positioning", "aggregated", "leverage"],
});

for (const base of ["BTC", "ETH"]) {
  registerCommand({
    id: `open-interest.${base}`,
    group: "Panels",
    title: `Open Interest: ${base} aggregated`,
    icon: Layers,
    keywords: ["oi", "open interest", base.toLowerCase()],
    run: () => openPanel("open-interest", { base }, { title: `${base} OI` }),
  });
}
