"use client";

import { Suspense, useCallback, useSyncExternalStore } from "react";
import { Lock } from "lucide-react";
import type { IDockviewPanelProps } from "dockview-react";
import { ANON_LIMITS, GUEST_PANELS, useEntitlements, useGuest, type GatedFeature } from "@/core/entitlements";
import { getPanel } from "@/core/panels";
import { PanelBoundary } from "./PanelBoundary";
import { LogoLoader } from "@/shell/LogoLoader";

export interface HostParams {
  panelType: string;
  channel?: string;
  [k: string]: unknown;
}

/**
 * Why a guest may not use this window, if so. Layouts saved while signed in
 * (or before limits applied) can hold more than a guest could open.
 */
function useLock({ api, containerApi, params }: IDockviewPanelProps<HostParams>): GatedFeature | null {
  const guest = useGuest();
  const overLimit = useSyncExternalStore(
    (changed) => {
      const subs = [containerApi.onDidAddPanel(changed), containerApi.onDidRemovePanel(changed)];
      return () => subs.forEach((s) => s.dispose());
    },
    () =>
      containerApi.panels
        .filter((p) => GUEST_PANELS.includes(p.params?.panelType))
        .findIndex((p) => p.id === api.id) >= ANON_LIMITS.panels,
  );
  if (!guest) return null;
  if (!GUEST_PANELS.includes(params.panelType)) return "pro-panel";
  return overLimit ? "multi-panel" : null;
}

function LockedPanel({ feature, title }: { feature: GatedFeature; title: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 bg-surface p-6 text-center">
      <Lock size={18} className="text-terra" />
      <div className="text-[14px] font-semibold">{title}</div>
      <p className="max-w-64 text-[12px] text-muted">
        {feature === "pro-panel" ? "This window needs a free account." : `Without an account you can use ${ANON_LIMITS.panels} windows. Close one, or sign in.`}
      </p>
      <button
        onClick={() => useEntitlements.getState().openPrompt(feature)}
        className="btn-primary mt-1 h-8 rounded-lg px-3.5 text-[13px] font-semibold"
      >
        Sign in to open
      </button>
    </div>
  );
}

/** dockview's single component: looks up the panel definition and renders it. */
export function PanelHost(props: IDockviewPanelProps<HostParams>) {
  const { api, params } = props;
  const def = getPanel(params.panelType);
  const lock = useLock(props);

  const updateParams = useCallback(
    (patch: Record<string, unknown>) => api.updateParameters({ ...api.getParameters(), ...patch }),
    [api],
  );
  const setTitle = useCallback((t: string) => api.setTitle(t), [api]);

  if (!def) {
    return <div className="p-4 text-sm text-muted">Unknown panel “{params.panelType}”.</div>;
  }
  if (lock) return <LockedPanel feature={lock} title={def.title} />;
  const C = def.component;
  return (
    <div className="h-full w-full overflow-hidden bg-surface">
      <PanelBoundary key={params.panelType} title={def.title}>
        <Suspense fallback={<LogoLoader />}>
          <C panelId={api.id} params={params} updateParams={updateParams} setTitle={setTitle} />
        </Suspense>
      </PanelBoundary>
    </div>
  );
}
