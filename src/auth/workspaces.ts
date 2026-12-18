"use client";

import { create } from "zustand";
import { gate } from "@/core/entitlements";
import { useWorkspace } from "@/core/workspace";
import { workspacesApi, type WorkspaceSummary } from "./client";
import { applySnapshot, syncNow, takeSnapshot } from "./workspaceSync";

/** Client state + actions for named, saved workspaces (gated by "save-layout"). */

export type WorkspacesDialogMode = "save" | "open" | "manage";

interface WorkspacesState {
  list: WorkspaceSummary[];
  loaded: boolean;
  /** Workspace last opened or saved in this tab (for "Update …"). */
  activeId: string | null;
  dialog: WorkspacesDialogMode | null;
  error: string | null;
}

export const useWorkspaces = create<WorkspacesState>(() => ({
  list: [],
  loaded: false,
  activeId: null,
  dialog: null,
  error: null,
}));

const set = useWorkspaces.setState;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export async function refreshWorkspaces() {
  try {
    set({ list: await workspacesApi.list(), loaded: true, error: null });
  } catch (e) {
    set({ error: errMsg(e) });
  }
}

export function resetWorkspaces() {
  set({ list: [], loaded: false, activeId: null, dialog: null, error: null });
}

/** Open the workspaces dialog; prompts sign-in for anonymous users. */
export function openWorkspacesDialog(mode: WorkspacesDialogMode) {
  if (!gate("save-layout")) return;
  set({ dialog: mode, error: null });
  void refreshWorkspaces();
}

export function closeWorkspacesDialog() {
  set({ dialog: null, error: null });
}

export async function saveWorkspaceAs(name: string) {
  const api = useWorkspace.getState().api;
  if (!api || !gate("save-layout")) return null;
  const snap = takeSnapshot(api);
  const w = await workspacesApi.create(name.trim(), snap.layout, snap.links);
  set((s) => ({ activeId: w.id, list: [w, ...s.list.filter((x) => x.id !== w.id)] }));
  return w;
}

export async function overwriteWorkspace(id: string) {
  const api = useWorkspace.getState().api;
  if (!api || !gate("save-layout")) return null;
  const snap = takeSnapshot(api);
  const w = await workspacesApi.update(id, { layout: snap.layout, links: snap.links });
  set((s) => ({ activeId: w.id, list: [w, ...s.list.filter((x) => x.id !== w.id)] }));
  return w;
}

export async function openWorkspace(id: string) {
  const api = useWorkspace.getState().api;
  if (!api || !gate("save-layout")) return;
  const w = await workspacesApi.get(id);
  applySnapshot(api, { layout: w.layout, links: w.links });
  set({ activeId: w.id });
  syncNow();
}

export async function renameWorkspace(id: string, name: string) {
  const w = await workspacesApi.update(id, { name: name.trim() });
  set((s) => ({ list: s.list.map((x) => (x.id === id ? w : x)) }));
}

export async function deleteWorkspace(id: string) {
  await workspacesApi.remove(id);
  set((s) => ({ list: s.list.filter((x) => x.id !== id), activeId: s.activeId === id ? null : s.activeId }));
}

export const workspaceErrorMessage = errMsg;
