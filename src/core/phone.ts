"use client";

import { useSyncExternalStore } from "react";

/** Phones, upright or on their side. The same rule is the `phone:` variant in app/globals.css. */
const QUERY = "(max-width: 767px), (max-height: 500px) and (pointer: coarse)";

const list = () => (typeof matchMedia === "undefined" ? null : matchMedia(QUERY));

/** On a phone one window fills the screen, and the bar at the bottom switches between them. */
export const isPhone = () => list()?.matches ?? false;

const subscribe = (changed: () => void) => {
  const l = list();
  l?.addEventListener("change", changed);
  return () => l?.removeEventListener("change", changed);
};

export const usePhone = () => useSyncExternalStore(subscribe, isPhone, () => false);
