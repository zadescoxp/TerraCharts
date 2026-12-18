import type { LucideIcon } from "lucide-react";

/**
 * Commands shown in the Cmd/Ctrl+K palette. Panels and workstreams register
 * their own; the instrument search group is provided by the shell.
 */
export interface Command {
  id: string;
  group: "Panels" | "Layout" | "Chart" | "Options" | "Account" | "General";
  title: string;
  icon?: LucideIcon;
  keywords?: string[];
  /** Display-only shortcut hint, e.g. "⌘⇧L". */
  shortcut?: string;
  run: () => void;
}

const commands = new Map<string, Command>();
const listeners = new Set<() => void>();
let snapshot: Command[] = [];
const emit = () => {
  snapshot = [...commands.values()];
  listeners.forEach((l) => l());
};

export function registerCommand(cmd: Command) {
  commands.set(cmd.id, cmd);
  emit();
  return () => {
    commands.delete(cmd.id);
    emit();
  };
}

/** Stable snapshot (safe for useSyncExternalStore). */
export function listCommands() {
  return snapshot;
}

export function subscribeCommands(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
