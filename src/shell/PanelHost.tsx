"use client";

import { Suspense, useCallback } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import { getPanel } from "@/core/panels";
import { PanelBoundary } from "./PanelBoundary";
import { LogoLoader } from "@/shell/LogoLoader";

export interface HostParams {
  panelType: string;
  channel?: string;
  [k: string]: unknown;
}

/** dockview's single component: looks up the panel definition and renders it. */
export function PanelHost(props: IDockviewPanelProps<HostParams>) {
  const { api, params } = props;
  const def = getPanel(params.panelType);

  const updateParams = useCallback(
    (patch: Record<string, unknown>) => api.updateParameters({ ...api.getParameters(), ...patch }),
    [api],
  );
  const setTitle = useCallback((t: string) => api.setTitle(t), [api]);

  if (!def) {
    return <div className="p-4 text-sm text-muted">Unknown panel “{params.panelType}”.</div>;
  }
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
