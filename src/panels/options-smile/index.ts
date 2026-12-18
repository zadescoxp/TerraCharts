import { lazy } from "react";
import { Spline } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand } from "@/options/commands";
import type { SmileParams } from "./SmilePanel";

registerPanel<SmileParams>({
  id: "options-smile",
  title: "Volatility Smile",
  category: "options",
  icon: Spline,
  description: "IV by strike, delta or moneyness per expiry; overlay expiries or compare venues.",
  component: lazy(() => import("./SmilePanel")),
  defaultParams: { channel: "terra", x: "strike" },
  keywords: ["smile","skew","iv","implied volatility","strike","delta"],
});

registerOptionsCommand("options-smile", "Volatility smile", Spline, ["smile iv curve"]);
