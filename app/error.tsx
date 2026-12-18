"use client";

import { useEffect } from "react";
import { layoutKey } from "@/shell/layoutKey";

/** Last resort for the terminal itself. Windows have their own boundary. */
export default function TerminalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  const button = "h-9 rounded-lg px-4 text-[13px] font-semibold";
  return (
    <main className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-lg font-semibold">The terminal stopped working</h1>
      <p className="max-w-md text-[13px] text-muted">Try again first. If it stops again, start with the default windows. Drawings and saved workspaces are kept.</p>
      <div className="flex gap-2">
        <button className={`${button} btn-primary`} onClick={() => retry()}>Try again</button>
        <button
          className={`${button} border border-line-strong hover:bg-raised`}
          onClick={() => {
            try {
              localStorage.removeItem(layoutKey());
            } catch {}
            window.location.reload();
          }}
        >
          Use default windows
        </button>
      </div>
    </main>
  );
}
