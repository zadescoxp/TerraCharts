"use client";

import { createAuthClient } from "better-auth/react";

/** Browser auth client. Same-origin; endpoints live under /api/auth. */
export const authClient = createAuthClient({ basePath: "/api/auth" });

export interface OAuthProviders {
  /** Hosted Kinde sign-in replaces the local email form. */
  kinde: boolean;
  github: boolean;
  google: boolean;
}

let providers: Promise<OAuthProviders> | null = null;
export function loadProviders(): Promise<OAuthProviders> {
  providers ??= fetch("/api/auth/providers")
    .then((r) => {
      if (!r.ok) throw new Error("Sign-in is unavailable");
      return r.json();
    })
    .catch((e) => {
      providers = null; // ask again next time
      throw e;
    });
  return providers;
}

const STARTED = "terra.signin.started";

/** Leave for Kinde's sign-in or sign-up page. It returns to the terminal. */
export function startKinde(flow: "login" | "register") {
  try {
    sessionStorage.setItem(STARTED, "1");
  } catch {}
  window.location.assign(`/api/auth/${flow}`);
}

/** True once, on the first load after coming back from Kinde. */
export function returnedFromKinde(): boolean {
  try {
    const started = sessionStorage.getItem(STARTED) === "1";
    sessionStorage.removeItem(STARTED);
    return started;
  } catch {
    return false;
  }
}

export async function signOut() {
  const { kinde } = await loadProviders();
  if (kinde) window.location.assign("/api/auth/logout");
  else await authClient.signOut();
}

// ---- typed REST helpers for /api/workspaces and /api/user/prefs ----------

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

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (body !== undefined) headers.set("content-type", "application/json");
  const r = await fetch(url, {
    method,
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...init,
    headers,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, (data as { error?: string }).error ?? r.statusText);
  return data as T;
}

export const workspacesApi = {
  list: () => call<{ workspaces: WorkspaceSummary[] }>("GET", "/api/workspaces").then((d) => d.workspaces),
  get: (id: string) =>
    call<{ workspace: Workspace }>("GET", `/api/workspaces/${encodeURIComponent(id)}`).then((d) => d.workspace),
  create: (name: string, layout: unknown, links: WorkspaceLinks) =>
    call<{ workspace: Workspace }>("POST", "/api/workspaces", { name, layout, links }).then((d) => d.workspace),
  update: (id: string, patch: { name?: string; layout?: unknown; links?: WorkspaceLinks }) =>
    call<{ workspace: Workspace }>("PUT", `/api/workspaces/${encodeURIComponent(id)}`, patch).then(
      (d) => d.workspace,
    ),
  remove: (id: string) => call<{ ok: true }>("DELETE", `/api/workspaces/${encodeURIComponent(id)}`),
};

/**
 * Per-user key/value prefs (JSON values). Contract in ARCHITECTURE.md.
 * `get` resolves null when the key is not set.
 */
export const prefsApi = {
  get: async <T = unknown>(key: string, init?: RequestInit): Promise<{ value: T; updatedAt: number } | null> => {
    try {
      return await call<{ value: T; updatedAt: number }>("GET", `/api/user/prefs/${encodeURIComponent(key)}`, undefined, init);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  list: (opts: { prefix?: string; keys?: string[] } = {}, init?: RequestInit) => {
    const q = new URLSearchParams();
    if (opts.prefix) q.set("prefix", opts.prefix);
    if (opts.keys) q.set("keys", opts.keys.join(","));
    return call<{ prefs: Record<string, { value: unknown; updatedAt: number }> }>(
      "GET",
      `/api/user/prefs${q.size ? `?${q}` : ""}`,
      undefined,
      init,
    ).then((d) => d.prefs);
  },
  put: <T>(key: string, value: T, init?: RequestInit) =>
    call<{ key: string; value: T; updatedAt: number }>(
      "PUT",
      `/api/user/prefs/${encodeURIComponent(key)}`,
      { value },
      init,
    ),
  remove: (key: string, init?: RequestInit) =>
    call<{ ok: boolean }>("DELETE", `/api/user/prefs/${encodeURIComponent(key)}`, undefined, init),
};
