import type { Metadata } from "next";
import { TerminalLoader } from "@/shell/TerminalLoader";

export const metadata: Metadata = { title: "Terminal · TerraCharts" };

export default function Page() {
  return <TerminalLoader />;
}
