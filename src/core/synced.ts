"use client";

import { create } from "zustand";
import { prefsApi } from "@/auth/client";
import { useEntitlements } from "./entitlements";

/**
 * A value kept on this device and, for signed-in users, in their account.
 * Guests and each account have their own local copy. Every write reads the
 * account copy first and merges, so two open devices do not erase each other.
 */
export interface SyncedOptions<T> {
  /** localStorage key. */
  storage: string;
  /** Key in /api/user/prefs. */
  pref: string;
  initial: T;
  /** Validate untrusted JSON. Null when unusable. */
  parse: (v: unknown) => T | null;
  merge: (local: T, other: T) => T;
  /** What signing in does with a guest's value: move it into the account, or use it only for a new account. */
  guest: "move" | "if-new";
}

const PULL_MIN_MS = 30_000;

export function synced<T>(o: SyncedOptions<T>) {
  const use = create<{ value: T; account?: string }>(() => ({ value: o.initial, account: undefined }));
  const account = () => useEntitlements.getState().user?.id;
  const keyOf = (id?: string) => (id ? `${o.storage}:${id}` : o.storage);
  const session = (id: string) => ({ headers: { "X-Terra-User": id } });

  const read = (id?: string): T | null => {
    try {
      return o.parse(JSON.parse(localStorage.getItem(keyOf(id)) ?? "null"));
    } catch {
      return null;
    }
  };
  const adopt = (id: string | undefined, value: T) => {
    use.setState({ value, account: id });
    try {
      localStorage.setItem(keyOf(id), JSON.stringify(value));
    } catch {} // storage full or disabled: keep it for this visit
  };

  let queue = Promise.resolve();
  let dirty = false;
  let pulledAt = 0;

  /** Merge with the account copy, then write back when ours has something new. */
  const sync = (id: string, first: boolean) => {
    queue = queue
      .then(async () => {
        if (id !== account() || (!first && !dirty)) return;
        pulledAt = Date.now();
        const pref = await prefsApi.get(o.pref, session(id));
        if (id !== account()) return;
        dirty = false;
        const remote = pref ? o.parse(pref.value) : null;
        let next = use.getState().value;
        if (remote) next = o.merge(next, remote);
        const guest = first ? read() : null;
        if (guest && o.guest === "move") next = o.merge(next, guest);
        else if (guest && !remote && !read(id)) next = guest;
        adopt(id, next);
        if (JSON.stringify(next) !== JSON.stringify(remote) && (remote || JSON.stringify(next) !== JSON.stringify(o.initial)))
          await prefsApi.put(o.pref, next, session(id));
        if (guest && o.guest === "move") localStorage.removeItem(keyOf());
      })
      .catch(() => {
        dirty = true; // offline: the next edit or visit tries again
      });
  };

  const set = (fn: (v: T) => T) => {
    const id = account();
    adopt(id, fn(use.getState().value));
    dirty = true;
    if (id) sync(id, false);
  };

  if (typeof window !== "undefined") {
    use.setState({ value: read() ?? o.initial });
    useEntitlements.subscribe((s, prev) => {
      if (s.user?.id === prev.user?.id) return;
      const id = s.user?.id;
      dirty = false;
      use.setState({ value: read(id) ?? o.initial, account: id });
      if (id) sync(id, true);
    });
    window.addEventListener("storage", (e) => {
      if (e.key !== keyOf(account())) return;
      const value = read(account());
      if (value) use.setState({ value });
    });
    document.addEventListener("visibilitychange", () => {
      const id = account();
      if (id && !document.hidden && Date.now() - pulledAt > PULL_MIN_MS) sync(id, true);
    });
  }

  return { use, set };
}
