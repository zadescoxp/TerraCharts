import { lazy } from "react";
import { ChartColumn } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { OiParams } from "./OpenInterestPanel";

registerPanel<OiParams>({
  id: "options-oi",
  title: "OI by Strike",
  category: "options",
  icon: ChartColumn,
  description: "Call vs put open interest and volume by strike with max pain.",
  component: lazy(() => import("./OpenInterestPanel")),
  defaultParams: { channel: "terra", metric: "oi", unit: "coin" },
  keywords: ["open interest","volume","max pain","put call ratio","strikes"],
});

registerOptionsCommand("options-oi", "Open interest by strike", ChartColumn, ["oi max pain put call"]);
