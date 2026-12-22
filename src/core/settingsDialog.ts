"use client";

import { create } from "zustand";

export type SettingsSection = "profile" | "chart" | "alerts" | "paper" | "shortcuts" | "general";

/** Which settings section is open. `null` when closed. */
export const useSettingsDialog = create<{ section: SettingsSection | null }>(() => ({ section: null }));
export const openSettings = (section: SettingsSection = "profile") => useSettingsDialog.setState({ section });
export const closeSettings = () => useSettingsDialog.setState({ section: null });
