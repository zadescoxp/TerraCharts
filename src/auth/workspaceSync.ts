"use client";

import { create } from "zustand";
import type { DockviewApi } from "dockview-react";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { isPhone } from "@/core/phone";
import { prefsApi, type WorkspaceLinks } from "./client";

/**
 * Server sync of the *current* layout for signed-in users, stored in the
 * per-user prefs under `currentKey()`. Phones show one window at a time, so they
 * keep their own and never touch the layout of wider screens.
 *
 * - Page load with a session ("restore"): if another device wrote last, the
 *   server layout replaces the local one silently.
 * - Signing in during the visit ("interactive"): the visitor may have just
 *   built a layout, so we never overwrite it silently — we offer the synced one
 *   (`useSyncOffer`) and pause autosave until they choose.
 * - Afterwards, layout and link-channel changes autosave (debounced).
 */

const currentKey = () => (isPhone() ? "workspace.current.phone" : "workspace.current");
const lastPushKey = () => (isPhone() ? "terra.sync.lastPush.phone" : "terra.sync.lastPush"); // `${userId}:${updatedAt}` of this device's last write
const DEBOUNCE_MS = 1500;

export interface Snapshot {
  layout: unknown;
  links: WorkspaceLinks;
}

// ---- snapshot / apply ------------------------------------------------------

export function takeSnapshot(api: DockviewApi): Snapshot {
  const s = useWorkspace.getState();
  return {
    layout: api.toJSON(),
    links: { channels: { ...s.channels }, optionsUnderlying: { ...s.optionsUnderlying } },
  };
}

let applying = false;

type DockLayout = { grid?: { root?: GridNode; width?: number; height?: number }; panels?: Record<string, unknown>; activeGroup?: string };
type GridNode = { type: string; data: GridNode[] | { id?: string; views?: string[]; activeView?: string } };

/** The same windows as tabs of one group, for a phone. */
export function asOneGroup(layout: unknown): unknown {
  const l = layout as DockLayout;
  const views = Object.keys(l?.panels ?? {});
  if (!views.length) return layout;
  let activeView = views[0];
  const visit = (n?: GridNode) => {
    if (!n) return;
    if (Array.isArray(n.data)) n.data.forEach(visit);
    else if (n.data.activeView && n.data.id === l.activeGroup) activeView = n.data.activeView;
  };
  visit(l.grid?.root);
  const width = l.grid?.width ?? 400, height = l.grid?.height ?? 600;
  return {
    grid: { root: { type: "branch", data: [{ type: "leaf", data: { id: "1", views, activeView }, size: width }], size: height }, width, height, orientation: "HORIZONTAL" },
    panels: l.panels,
    activeGroup: "1",
  };
}

export function applySnapshot(api: DockviewApi, snap: Snapshot) {
  applying = true;
  try {
    const { channels, optionsUnderlying } = snap.links ?? {};
    useWorkspace.setState((s) => ({
      channels: { ...s.channels, ...(channels as Record<LinkChannel, string> | undefined) },
      optionsUnderlying: {
        ...s.optionsUnderlying,
        ...(optionsUnderlying as Record<LinkChannel, string> | undefined),
      },
    }));
    api.fromJSON((isPhone() ? asOneGroup(snap.layout) : snap.layout) as Parameters<DockviewApi["fromJSON"]>[0]);
  } finally {
    applying = false;
  }
}

function whenApi(): Promise<DockviewApi> {
  const api = useWorkspace.getState().api;
  if (api) return Promise.resolve(api);
  return new Promise((resolve) => {
    const off = useWorkspace.subscribe((s) => {
      if (s.api) {
        off();
        resolve(s.api);
      }
    });
  });
}

// ---- offer UI state ----------------------------------------------------------

interface SyncOfferState {
  offer: { updatedAt: number; snap: Snapshot } | null;
  status: "idle" | "saving" | "saved" | "error";
}
export const useSyncOffer = create<SyncOfferState>(() => ({ offer: null, status: "idle" }));

// ---- engine ------------------------------------------------------------------

let userId: string | null = null;
/** Where this session saves. Fixed when syncing starts. */
let syncKey = "";
let paused = true;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastPushed = "";
let wired = false;

function recordPush(uid: string, updatedAt: number) {
  try {
    localStorage.setItem(lastPushKey(), `${uid}:${updatedAt}`);
  } catch {}
}

async function push(keepalive = false) {
  clearTimeout(timer);
  timer = undefined;
  const api = useWorkspace.getState().api;
  const uid = userId;
  // A window resized across the phone limit shows the other layout: do not mix them.
  if (!api || !uid || paused || syncKey !== currentKey()) return;
  const snap = takeSnapshot(api);
  const body = JSON.stringify(snap);
  if (body === lastPushed) return;
  useSyncOffer.setState({ status: "saving" });
  try {
    const r = await prefsApi.put(syncKey, snap, { keepalive, headers: { "X-Terra-User": uid } });
    if (uid !== userId) return;
    lastPushed = body;
    recordPush(uid, r.updatedAt);
    useSyncOffer.setState({ status: "saved" });
  } catch {
    if (uid === userId) useSyncOffer.setState({ status: "error" });
  }
}

function schedule() {
  if (!userId || paused || applying) return;
  clearTimeout(timer);
  timer = setTimeout(() => void push(), DEBOUNCE_MS);
}

/** Attach listeners once: dockview layout changes + link-channel changes. */
function wire() {
  if (wired) return;
  wired = true;
  let attached: DockviewApi | null = null;
  const attach = (api: DockviewApi | null) => {
    if (!api || api === attached) return;
    attached = api;
    api.onDidLayoutChange(schedule);
  };
  attach(useWorkspace.getState().api);
  useWorkspace.subscribe((s, prev) => {
    attach(s.api);
    if (s.channels !== prev.channels || s.optionsUnderlying !== prev.optionsUnderlying) schedule();
  });
  window.addEventListener("pagehide", () => {
    if (timer) void push(true);
  });
}

/**
 * Called by the session sync whenever the session user changes.
 * `interactive` = the user signed in during this visit.
 */
export async function onSessionUser(uid: string | null, interactive: boolean) {
  if (uid === userId) return;
  wire();
  clearTimeout(timer);
  userId = uid;
  syncKey = currentKey();
  paused = true;
  lastPushed = "";
  useSyncOffer.setState({ offer: null, status: "idle" });
  if (!uid) return;

  const api = await whenApi();
  let remote: Awaited<ReturnType<typeof prefsApi.get<Snapshot>>>;
  try {
    remote = await prefsApi.get<Snapshot>(syncKey, { headers: { "X-Terra-User": uid } });
  } catch {
    // A failed read must not overwrite a layout stored on another device.
    if (uid === userId) useSyncOffer.setState({ status: "error" });
    return;
  }
  if (uid !== userId) return; // signed out / switched meanwhile

  const local = takeSnapshot(api);
  if (!remote || !remote.value?.layout) {
    paused = false;
    void push();
    return;
  }
  if (JSON.stringify(remote.value) === JSON.stringify(local)) {
    lastPushed = JSON.stringify(local);
    recordPush(uid, remote.updatedAt);
    paused = false;
    return;
  }
  let lastMine = "";
  try {
    lastMine = localStorage.getItem(lastPushKey()) ?? "";
  } catch {}
  const thisDeviceWroteLast = lastMine === `${uid}:${remote.updatedAt}`;

  if (!interactive) {
    if (!thisDeviceWroteLast) {
      applySnapshot(api, remote.value);
      lastPushed = JSON.stringify(takeSnapshot(api));
      recordPush(uid, remote.updatedAt);
    }
    paused = false;
    if (thisDeviceWroteLast) void push();
    return;
  }
  // Interactive sign-in: ask before replacing what is on screen.
  useSyncOffer.setState({ offer: { updatedAt: remote.updatedAt, snap: remote.value } });
}

/** Resolve the interactive offer. */
export async function resolveOffer(load: boolean) {
  const { offer } = useSyncOffer.getState();
  useSyncOffer.setState({ offer: null });
  const api = useWorkspace.getState().api;
  if (!offer || !api || !userId) return;
  if (load) {
    applySnapshot(api, offer.snap);
    lastPushed = JSON.stringify(takeSnapshot(api));
    recordPush(userId, offer.updatedAt);
    paused = false;
  } else {
    paused = false;
    await push();
  }
}

/** Push now (e.g. after opening a saved workspace). */
export function syncNow() {
  if (!userId || paused) return;
  void push();
}
