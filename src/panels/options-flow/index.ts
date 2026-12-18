import { lazy } from "react";
import { Waves } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { FlowParams } from "./FlowPanel";

registerPanel<FlowParams>({
  id: "options-flow",
  title: "Options Flow",
  category: "options",
  icon: Waves,
  description: "Large option prints and blocks, 24h backfill then live from Deribit and Bybit.",
  component: lazy(() => import("./FlowPanel")),
  defaultParams: { channel: "terra", minPremium: 10000 },
  keywords: ["flow","trades","blocks","prints","tape","whales"],
});

registerOptionsCommand("options-flow", "Options flow", Waves, ["trades blocks tape"]);
