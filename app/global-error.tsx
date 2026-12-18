"use client";

import { useEffect } from "react";

/** Replaces the whole document, so it cannot use the app's styles or fonts. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeContent: "center", gap: 16, textAlign: "center", background: "#05070c", color: "#e9edf5", fontFamily: "system-ui, sans-serif" }}>
        <title>TerraCharts could not open</title>
        <h1 style={{ fontSize: 18, margin: 0 }}>TerraCharts could not open</h1>
        <button onClick={() => retry()} style={{ height: 36, padding: "0 16px", border: 0, borderRadius: 8, background: "#1668e8", color: "#fff", fontWeight: 600, cursor: "pointer", justifySelf: "center" }}>Try again</button>
      </body>
    </html>
  );
}
