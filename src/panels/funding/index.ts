import { lazy } from "react";
import { Percent } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerCommand } from "@/core/commands";
import { openPanel } from "@/core/workspace";
import type { FundingParams } from "./FundingPanel";

registerPanel<FundingParams>({
  id: "funding",
  title: "Funding",
  category: "futures",
  icon: Percent,
  description: "Cross-venue funding matrix with backfilled funding history per venue.",
  component: lazy(() => import("./FundingPanel")),
  defaultParams: { channel: "terra", mode: "apr", days: 30 },
  keywords: ["funding rate", "carry", "perpetual", "apr", "matrix"],
});

for (const base of ["BTC", "ETH", "SOL"]) {
  registerCommand({
    id: `funding.${base}`,
    group: "Panels",
    title: `Funding: ${base} across venues`,
    icon: Percent,
    keywords: ["funding", "rate", base.toLowerCase()],
    run: () => openPanel("funding", { base }, { title: `${base} funding` }),
  });
}
