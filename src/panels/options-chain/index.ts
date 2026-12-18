import { lazy } from "react";
import { Table2 } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { registerOptionsCommand, registerUnderlyingCommands } from "@/options/commands";
import type { ChainParams } from "./OptionChainPanel";

registerPanel<ChainParams>({
  id: "options-chain",
  title: "Option Chain",
  category: "options",
  icon: Table2,
  description: "Calls | strike | puts across Deribit, Bybit, OKX and Binance with IV, greeks, OI and best bid/ask.",
  component: lazy(() => import("./OptionChainPanel")),
  defaultParams: { channel: "terra", range: 15, view: "greeks" },
  keywords: ["options", "chain", "calls", "puts", "greeks", "iv", "strikes", "deribit"],
});

registerOptionsCommand("options-chain", "Option chain", Table2, ["calls puts strikes greeks"]);
registerUnderlyingCommands();
