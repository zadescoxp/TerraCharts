import { lazy } from "react";
import { ArrowLeftRight } from "lucide-react";
import { registerPanel } from "@/core/panels";
import type { PaperParams } from "./PaperPanel";

registerPanel<PaperParams>({
  id: "paper",
  title: "Paper trading",
  category: "paper",
  icon: ArrowLeftRight,
  description: "Practise orders on live prices with pretend money",
  component: lazy(() => import("./PaperPanel")),
  defaultParams: { channel: "terra" },
  dock: "bottom",
  keywords: ["practice", "demo", "simulate", "order", "buy", "sell", "position", "long", "short", "pnl"],
});
