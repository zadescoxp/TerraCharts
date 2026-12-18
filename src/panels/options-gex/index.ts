import { lazy } from "react";
import { Magnet } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { GexParams } from "./GexPanel";

registerPanel<GexParams>({
  id: "options-gex",
  title: "Dealer Gamma",
  category: "options",
  icon: Magnet,
  description: "Where dealers hedge, by strike",
  component: lazy(() => import("./GexPanel")),
  defaultParams: { channel: "terra", mode: "net", lower: "profile" },
  keywords: ["gex","gamma","dealer","dex","zero gamma","flip","walls"],
});

registerOptionsCommand("options-gex", "Dealer gamma / GEX", Magnet, ["gex dex gamma flip"]);
