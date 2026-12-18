import { lazy } from "react";
import { CalendarRange } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerCommand } from "@/core/commands";
import { openPanel } from "@/core/workspace";
import type { BasisParams } from "./BasisPanel";

registerPanel<BasisParams>({
  id: "basis",
  title: "Basis & Term Structure",
  category: "futures",
  icon: CalendarRange,
  description: "Annualised basis curve of dated futures across venues, with backfilled basis history.",
  component: lazy(() => import("./BasisPanel")),
  defaultParams: { channel: "terra", res: "1h" },
  keywords: ["basis", "term structure", "contango", "backwardation", "dated futures", "expiry", "carry"],
});

for (const base of ["BTC", "ETH"]) {
  registerCommand({
    id: `basis.${base}`,
    group: "Panels",
    title: `Basis: ${base} term structure`,
    icon: CalendarRange,
    keywords: ["basis", "futures", "curve", base.toLowerCase()],
    run: () => openPanel("basis", { base }, { title: `${base} basis` }),
  });
}
