import { lazy } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { TermParams } from "./TermStructurePanel";

registerPanel<TermParams>({
  id: "options-term",
  title: "Term Structure",
  category: "options",
  icon: ChartNoAxesCombined,
  description: "Implied volatility by expiry",
  component: lazy(() => import("./TermStructurePanel")),
  defaultParams: { channel: "terra", range: "30D", byVenue: true },
  keywords: ["term structure","atm","dvol","realised","contango","backwardation"],
});

registerOptionsCommand("options-term", "Term structure & DVOL", ChartNoAxesCombined, ["dvol atm iv term"]);
