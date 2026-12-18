"use client";

import { useSyncExternalStore } from "react";

/** Google Analytics ID, or "" when the build was not given one (deploy/.env). */
const given = process.env.NEXT_PUBLIC_GA_ID ?? "";
export const GA_ID = /^G-[A-Z0-9]+$/.test(given) ? given : "";

const KEY = "terra.analytics";
const listeners = new Set<() => void>();
let memory: string | null = null; // used when the browser blocks storage
let reopened = false;

type Choice = "yes" | "no" | "ask";

function choice(): Choice {
  let v = memory;
  try { v = localStorage.getItem(KEY) ?? memory; } catch {}
  if (v === "yes" || v === "no") return v;
  // A browser that asks sites not to track has already answered.
  return (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl ? "no" : "ask";
}
const changed = () => listeners.forEach((f) => f());
function subscribe(f: () => void) {
  listeners.add(f);
  window.addEventListener("storage", f); // chosen in another tab
  return () => {
    listeners.delete(f);
    window.removeEventListener("storage", f);
  };
}

/** The visitor's answer, or null while the page is still loading. */
export const useConsent = () => useSyncExternalStore<Choice | null>(subscribe, choice, () => null);
/** Whether to show the question. */
export const useAsking = () => useSyncExternalStore(subscribe, () => reopened || choice() === "ask", () => false);

export function askAgain() {
  reopened = true;
  changed();
}

export function setConsent(yes: boolean) {
  memory = yes ? "yes" : "no";
  try { localStorage.setItem(KEY, memory); } catch {}
  reopened = false;
  if (!yes) forget();
  changed();
}

/** Deletes Google's cookies. They sit on the widest domain the browser accepts. */
export function forget() {
  const parts = location.hostname.split(".");
  for (const c of document.cookie.split("; ")) {
    const name = c.split("=")[0];
    if (!name.startsWith("_ga")) continue;
    document.cookie = `${name}=; path=/; max-age=0`;
    parts.forEach((_, i) => (document.cookie = `${name}=; path=/; max-age=0; domain=${parts.slice(i).join(".")}`));
  }
}
