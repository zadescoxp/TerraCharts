import { lazy } from "react";
import { Calculator } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { StrategyParams } from "./StrategyPanel";

registerPanel<StrategyParams>({
  id: "options-strategy",
  title: "Strategy Builder",
  category: "options",
  icon: Calculator,
  description: "Multi-leg option strategies: payoff at expiry and today, greeks, presets.",
  component: lazy(() => import("./StrategyPanel")),
  defaultParams: { channel: "terra", legs: [] },
  keywords: ["strategy","payoff","builder","straddle","spread","condor","legs"],
});

registerOptionsCommand("options-strategy", "Strategy builder", Calculator, ["payoff legs spread"]);
