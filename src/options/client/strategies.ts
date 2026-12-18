"use client";

import { prefsApi } from "@/auth/client";
import type { StrategyLeg } from "./legs";

/**
 * Saved strategies. Signed-in users store one preference key per strategy, so
 * two devices saving at once cannot overwrite each other. Guests (gates off)
 * keep a list in this browser, which stays listed after they sign in.
 */
export interface SavedStrategy {
  id: string;
  name: string;
  base: string;
  legs: StrategyLeg[];
  savedAt: number;
  where: "account" | "browser";
}
type Stored = Omit<SavedStrategy, "id" | "where">;

const LOCAL = "terracharts:option-strategies";
const PREFIX = "options.strategy:";
const MAX_LOCAL = 50;
const as = (userId: string) => ({ headers: { "X-Terra-User": userId } });

function valid(v: unknown): v is Stored {
  const s = v as Stored | null;
  return !!s && typeof s.name === "string" && typeof s.base === "string" && Number.isFinite(s.savedAt) && Array.isArray(s.legs) &&
    s.legs.every((l) => l && [l.expiry, l.strike, l.qty, l.entry, l.iv].every(Number.isFinite) && (l.optionType === "call" || l.optionType === "put"));
}

function readLocal(): Stored[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(LOCAL) ?? "[]");
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch {
    return [];
  }
}

const local = (): SavedStrategy[] => readLocal().map((s) => ({ ...s, id: s.name, where: "browser" }));

async function account(userId: string): Promise<SavedStrategy[]> {
  const prefs = await prefsApi.list({ prefix: PREFIX }, as(userId));
  return Object.entries(prefs).flatMap(([id, p]) => (valid(p.value) ? [{ ...p.value, id, where: "account" as const }] : []));
}

export async function listStrategies(userId?: string): Promise<SavedStrategy[]> {
  const all = [...(userId ? await account(userId) : []), ...local()];
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

/** Save under a name, replacing the strategy already saved there with that name. */
export async function saveStrategy(s: Pick<Stored, "name" | "base" | "legs">, userId?: string) {
  const value: Stored = { name: s.name, base: s.base, legs: s.legs, savedAt: Date.now() };
  if (userId) {
    const same = (await account(userId)).find((x) => x.name === s.name);
    await prefsApi.put(same?.id ?? `${PREFIX}${crypto.randomUUID()}`, value, as(userId));
  } else {
    localStorage.setItem(LOCAL, JSON.stringify([value, ...readLocal().filter((x) => x.name !== s.name)].slice(0, MAX_LOCAL)));
  }
}

export async function removeStrategy(s: SavedStrategy, userId?: string) {
  if (s.where === "account") {
    if (userId) await prefsApi.remove(s.id, as(userId));
  } else {
    localStorage.setItem(LOCAL, JSON.stringify(readLocal().filter((x) => x.name !== s.name)));
  }
}
