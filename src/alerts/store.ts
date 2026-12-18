"use client";

import { create } from "zustand";
import { gate } from "@/core/entitlements";
import { synced } from "@/core/synced";
import { useWorkspace } from "@/core/workspace";
import { fmtPrice } from "@/panels/market-watch/shared";
import { describe, mergeAlerts, parseAlerts, type Alert } from "./logic";

/** The person's alerts: on this device, and in their account when signed in. */
const store = synced<Alert[]>({
  storage: "terra:alerts:v1",
  pref: "alerts",
  initial: [],
  parse: parseAlerts,
  merge: mergeAlerts,
  guest: "move",
});

export const allAlerts = () => store.use.getState().value;
/** Every entry, removed ones included (kept for syncing). Filter `deleted` before showing. */
export const useAlerts = () => store.use((s) => s.value);
export const subscribeAlerts = (fn: () => void) => store.use.subscribe((s, prev) => s.value !== prev.value && fn());
export const isUnseen = (a: Alert) => !a.deleted && !!a.firedAt && a.seen === false;

export function addAlert(a: Pick<Alert, "instrumentId" | "label" | "metric" | "op" | "value" | "repeat" | "note">) {
  const now = Date.now();
  store.set((list) => [{ ...a, id: crypto.randomUUID(), status: "active", armed: true, createdAt: now, updatedAt: now }, ...list]);
}

export function replaceAlerts(changed: Alert[]) {
  if (!changed.length) return;
  const byId = new Map(changed.map((a) => [a.id, a]));
  store.set((list) => list.map((a) => byId.get(a.id) ?? a));
}

const patch = (pick: (a: Alert) => boolean, p: Partial<Alert>) =>
  replaceAlerts(allAlerts().filter(pick).map((a) => ({ ...a, ...p, updatedAt: Date.now() })));

export const pauseAlert = (id: string) => patch((a) => a.id === id, { status: "paused" });
/** Turn on again, also after it has gone off. */
export const resumeAlert = (id: string) => gate("alerts") && patch((a) => a.id === id, { status: "active", armed: true, seen: true });
export const removeAlert = (id: string) => patch((a) => a.id === id, { deleted: true });
export const markSeen = (id?: string) => patch((a) => isUnseen(a) && (!id || a.id === id), { seen: true });

export function alertText(a: Pick<Alert, "metric" | "op" | "value" | "instrumentId">, past = false) {
  return describe(a, (v) => fmtPrice(v, useWorkspace.getState().instruments[a.instrumentId]?.pricePrecision), past);
}

/** The new-alert window. `null` when closed. */
export const useAlertForm = create<{ instrumentId: string | null }>(() => ({ instrumentId: null }));
export function openAlertForm(instrumentId = useWorkspace.getState().channels.terra) {
  if (gate("alerts")) useAlertForm.setState({ instrumentId });
}
