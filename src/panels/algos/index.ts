import { lazy } from "react";
import { Bot } from "lucide-react";
import { registerPanel } from "@/core/panels";
import type { AlgosParams } from "./AlgosPanel";

registerPanel<AlgosParams>({
  id: "algos",
  title: "Algos",
  category: "paper",
  icon: Bot,
  description: "Set up rules, test them on past prices, then paper trade them",
  component: lazy(() => import("./AlgosPanel")),
  defaultParams: { channel: "terra" },
  dock: "side",
  keywords: ["algorithm", "bot", "automate", "strategy", "backtest", "test", "rules", "signals"],
});
