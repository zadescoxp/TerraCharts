"use client";

import { X } from "lucide-react";
import { FEATURE_COPY, useEntitlements } from "@/core/entitlements";

/**
 * Sign-in prompt shown when a gated feature is used. The auth workstream
 * replaces the body with real Better Auth forms (email/password + OAuth);
 * keep the open/close contract (`useEntitlements().prompt`).
 */
export function SignInDialog() {
  const { prompt, closePrompt } = useEntitlements();
  if (!prompt) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-sm" onMouseDown={closePrompt}>
      <div
        className="relative w-[400px] rounded-2xl border border-line-strong bg-overlay p-6 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button onClick={closePrompt} className="absolute right-4 top-4 text-faint hover:text-text" aria-label="Close">
          <X size={16} />
        </button>
        <h2 className="text-lg font-semibold">Sign in to TerraCharts</h2>
        <p className="mt-1.5 text-sm text-muted">
          {prompt === "manual" ? "Save layouts, stack indicators and use grid views." : FEATURE_COPY[prompt]}
        </p>
        <p className="mt-5 rounded-lg border border-dashed border-line-strong p-4 text-center text-xs text-faint">
          Accounts are coming in the next build.
        </p>
      </div>
    </div>
  );
}
