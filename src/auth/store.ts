import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";

/** Server-side data access for saved workspaces and per-user prefs. */

export const LIMITS = {
  workspacesPerUser: 100,
  workspaceBytes: 1_000_000,
  nameLength: 80,
  prefBytes: 512_000,
  prefsPerUser: 500,
} as const;

export const PREF_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$/;

export interface WorkspaceLinks {
  channels?: Record<string, string>;
  optionsUnderlying?: Record<string, string>;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface Workspace extends WorkspaceSummary {
  layout: unknown;
  links: WorkspaceLinks;
}

interface Row {
  id: string;
  name: string;
  layout: string;
  links: string;
  createdAt: number;
  updatedAt: number;
}

const toWorkspace = (r: Row): Workspace => ({
  id: r.id,
  name: r.name,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  layout: JSON.parse(r.layout),
  links: JSON.parse(r.links),
});

export function listWorkspaces(userId: string): WorkspaceSummary[] {
  return db()
    .prepare(
      "SELECT id, name, createdAt, updatedAt FROM user_workspace WHERE userId = ? ORDER BY updatedAt DESC",
    )
    .all(userId) as WorkspaceSummary[];
}

export function getWorkspace(userId: string, id: string): Workspace | null {
  const r = db().prepare("SELECT * FROM user_workspace WHERE userId = ? AND id = ?").get(userId, id) as
    | Row
    | undefined;
  return r ? toWorkspace(r) : null;
}

export function countWorkspaces(userId: string): number {
  return (db().prepare("SELECT COUNT(*) n FROM user_workspace WHERE userId = ?").get(userId) as { n: number }).n;
}

export function createWorkspace(userId: string, name: string, layout: unknown, links: WorkspaceLinks): Workspace {
  const now = Date.now();
  const id = randomUUID();
  db()
    .prepare(
      "INSERT INTO user_workspace (id, userId, name, layout, links, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, userId, name, JSON.stringify(layout), JSON.stringify(links), now, now);
  return getWorkspace(userId, id)!;
}

export function updateWorkspace(
  userId: string,
  id: string,
  patch: { name?: string; layout?: unknown; links?: WorkspaceLinks },
): Workspace | null {
  const cur = getWorkspace(userId, id);
  if (!cur) return null;
  db()
    .prepare("UPDATE user_workspace SET name = ?, layout = ?, links = ?, updatedAt = ? WHERE userId = ? AND id = ?")
    .run(
      patch.name ?? cur.name,
      JSON.stringify(patch.layout ?? cur.layout),
      JSON.stringify(patch.links ?? cur.links),
      Date.now(),
      userId,
      id,
    );
  return getWorkspace(userId, id);
}

export function deleteWorkspace(userId: string, id: string): boolean {
  return db().prepare("DELETE FROM user_workspace WHERE userId = ? AND id = ?").run(userId, id).changes > 0;
}

// ---- prefs ---------------------------------------------------------------

export interface Pref {
  key: string;
  value: unknown;
  updatedAt: number;
}

export function listPrefs(userId: string, opts: { prefix?: string; keys?: string[] } = {}): Pref[] {
  let rows: { key: string; value: string; updatedAt: number }[];
  if (opts.keys?.length) {
    const q = opts.keys.map(() => "?").join(",");
    rows = db()
      .prepare(`SELECT key, value, updatedAt FROM user_pref WHERE userId = ? AND key IN (${q})`)
      .all(userId, ...opts.keys) as typeof rows;
  } else if (opts.prefix) {
    rows = db()
      .prepare("SELECT key, value, updatedAt FROM user_pref WHERE userId = ? AND substr(key, 1, ?) = ?")
      .all(userId, opts.prefix.length, opts.prefix) as typeof rows;
  } else {
    rows = db().prepare("SELECT key, value, updatedAt FROM user_pref WHERE userId = ?").all(userId) as typeof rows;
  }
  return rows.map((r) => ({ key: r.key, value: JSON.parse(r.value), updatedAt: r.updatedAt }));
}

export function getPref(userId: string, key: string): Pref | null {
  const r = db().prepare("SELECT key, value, updatedAt FROM user_pref WHERE userId = ? AND key = ?").get(userId, key) as
    | { key: string; value: string; updatedAt: number }
    | undefined;
  return r ? { key: r.key, value: JSON.parse(r.value), updatedAt: r.updatedAt } : null;
}

export function countPrefs(userId: string): number {
  return (db().prepare("SELECT COUNT(*) n FROM user_pref WHERE userId = ?").get(userId) as { n: number }).n;
}

export function putPref(userId: string, key: string, value: unknown): Pref {
  const now = Date.now();
  db()
    .prepare(
      `INSERT INTO user_pref (userId, key, value, updatedAt) VALUES (?, ?, ?, ?)
       ON CONFLICT(userId, key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
    )
    .run(userId, key, JSON.stringify(value), now);
  return { key, value, updatedAt: now };
}

export function deletePref(userId: string, key: string): boolean {
  return db().prepare("DELETE FROM user_pref WHERE userId = ? AND key = ?").run(userId, key).changes > 0;
}

/** Remove everything a user has saved. */
export function deleteUserData(userId: string) {
  db().transaction(() => {
    db().prepare("DELETE FROM user_workspace WHERE userId = ?").run(userId);
    db().prepare("DELETE FROM user_pref WHERE userId = ?").run(userId);
  })();
}
