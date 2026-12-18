import { lazy } from "react";
import { Grid3x3 } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { SurfaceParams } from "./VolSurfacePanel";

registerPanel<SurfaceParams>({
  id: "options-surface",
  title: "Vol Surface",
  category: "options",
  icon: Grid3x3,
  description: "Implied vol surface strike × expiry as a heatmap or rotatable 3D mesh.",
  component: lazy(() => import("./VolSurfacePanel")),
  defaultParams: { channel: "terra", view: "heatmap", width: 0.4 },
  keywords: ["surface","heatmap","3d","iv","volatility"],
});

registerOptionsCommand("options-surface", "Vol surface", Grid3x3, ["3d heatmap"]);
