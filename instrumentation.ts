/** Collect history even before the first terminal opens on a persistent Node server. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [options, markets, bybit, liquidations] = await Promise.all([
    import("@/server/options/snapshotter"),
    import("@/server/venues/series"),
    import("@/server/options/bybit"),
    import("@/server/backfill/liquidationStreams"),
  ]);
  options.ensureSnapshotter();
  markets.startSnapshots();
  bybit.startBybitOptionHistory();
  liquidations.startLiquidations();
}
