/** Collect history even before the first terminal opens on a persistent Node server. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ ensureSnapshotter }, { startSnapshots }] = await Promise.all([
    import("@/server/options/snapshotter"),
    import("@/server/venues/series"),
  ]);
  ensureSnapshotter();
  startSnapshots();
}
