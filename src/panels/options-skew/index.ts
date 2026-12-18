import { lazy } from "react";
import { Scale } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { SkewParams } from "./SkewPanel";

registerPanel<SkewParams>({
  id: "options-skew",
  title: "Skew",
  category: "options",
  icon: Scale,
  description: "Demand for calls against puts",
  component: lazy(() => import("./SkewPanel")),
  defaultParams: { channel: "terra", tenor: "30", range: "1D" },
  keywords: ["skew","risk reversal","butterfly","25 delta","rr","bf"],
});

registerOptionsCommand("options-skew", "Skew (25Δ RR / BF)", Scale, ["risk reversal butterfly"]);
