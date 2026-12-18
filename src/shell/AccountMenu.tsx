"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  CloudOff,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  RefreshCw,
  Save,
  Settings,
  Trash2,
  UserRound,
} from "lucide-react";
import { useEntitlements } from "@/core/entitlements";
import { registerCommand } from "@/core/commands";
import { openSettings } from "@/core/settingsDialog";
import { Avatar, useDisplayName } from "./Avatar";
import { authClient, returnedFromKinde, signOut } from "@/auth/client";
import { onSessionUser, resolveOffer, useSyncOffer } from "@/auth/workspaceSync";
import {
  openWorkspace,
  openWorkspacesDialog,
  refreshWorkspaces,
  resetWorkspaces,
  useWorkspaces,
} from "@/auth/workspaces";
import { WorkspacesDialog } from "@/auth/WorkspacesDialog";

/** Keeps `useEntitlements` and the layout sync in step with the Better Auth session. */
function useSessionSync() {
  const { data, error, isPending: loading } = authClient.useSession();
  // A check that failed (offline, server restarting) says nothing about who this is: keep what we knew.
  const isPending = loading || (!!error && error.status !== 401 && !data);
  const setSession = useEntitlements((s) => s.setSession);
  const resolved = useRef(false);
  const id = data?.user?.id;
  const name = data?.user?.name;
  const email = data?.user?.email;
  const image = data?.user?.image ?? null;

  useEffect(() => {
    if (isPending) return;
    setSession(id ? { id, name: name ?? "", email: email ?? "", image } : null);
  }, [isPending, id, name, email, image, setSession]);

  useEffect(() => {
    if (isPending) return;
    // Signed in during this visit, in the page or on Kinde: ask before replacing the layout.
    const interactive = resolved.current || returnedFromKinde();
    resolved.current = true;
    void onSessionUser(id ?? null, interactive);
    if (id) void refreshWorkspaces();
    else resetWorkspaces();
  }, [isPending, id]);

  return isPending;
}

function useAccountCommands(signedIn: boolean) {
  const list = useWorkspaces((s) => s.list);

  useEffect(() => {
    const offs = [
      registerCommand({
        id: "account.workspace.save",
        group: "Account",
        title: "Save workspace",
        icon: Save,
        keywords: ["layout", "save", "workspace"],
        run: () => openWorkspacesDialog("save"),
      }),
      registerCommand({
        id: "account.workspace.open",
        group: "Account",
        title: "Open workspace…",
        icon: FolderOpen,
        keywords: ["layout", "load", "workspace"],
        run: () => openWorkspacesDialog("open"),
      }),
      registerCommand({
        id: "account.workspace.rename",
        group: "Account",
        title: "Rename workspace…",
        icon: Pencil,
        keywords: ["layout", "workspace"],
        run: () => openWorkspacesDialog("manage"),
      }),
      registerCommand({
        id: "account.workspace.delete",
        group: "Account",
        title: "Delete workspace…",
        icon: Trash2,
        keywords: ["layout", "remove", "workspace"],
        run: () => openWorkspacesDialog("manage"),
      }),
      signedIn
        ? registerCommand({
            id: "account.signout",
            group: "Account",
            title: "Sign out",
            icon: LogOut,
            run: () => void signOut().catch(() => {}),
          })
        : registerCommand({
            id: "account.signin",
            group: "Account",
            title: "Sign in / create account",
            icon: LogIn,
            run: () => useEntitlements.getState().openPrompt("manual"),
          }),
    ];
    return () => offs.forEach((o) => o());
  }, [signedIn]);

  // One searchable command per saved workspace.
  useEffect(() => {
    if (!signedIn) return;
    const offs = list.map((w) =>
      registerCommand({
        id: `account.workspace.open.${w.id}`,
        group: "Layout",
        title: `Open workspace: ${w.name}`,
        icon: LayoutDashboard,
        keywords: ["workspace", "layout"],
        run: () => void openWorkspace(w.id),
      }),
    );
    return () => offs.forEach((o) => o());
  }, [list, signedIn]);
}

function SyncOfferToast() {
  const offer = useSyncOffer((s) => s.offer);
  if (!offer) return null;
  return (
    <div className="fixed bottom-10 right-4 z-[95] w-[340px] phone:bottom-20 phone:left-4 phone:w-auto rounded-xl border border-line-strong bg-overlay p-4 shadow-2xl">
      <div className="flex items-center gap-2 text-[13px] font-medium">
        <RefreshCw size={14} className="text-terra" />
        Synced layout available
      </div>
      <p className="mt-1 text-[12px] text-muted">
        You have a layout saved from {new Date(offer.updatedAt).toLocaleString()}. Load it, or keep what is on screen
        and sync that instead?
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          onClick={() => void resolveOffer(false)}
          className="h-7 rounded-md px-2.5 text-[12px] text-muted hover:bg-white/5 hover:text-text"
        >
          Keep this one
        </button>
        <button
          onClick={() => void resolveOffer(true)}
          className="h-7 rounded-md btn-primary px-2.5 text-[12px] font-semibold text-white"
        >
          Load synced layout
        </button>
      </div>
    </div>
  );
}

export function AccountMenu() {
  const pending = useSessionSync();
  const { signedIn, user, openPrompt } = useEntitlements();
  const name = useDisplayName();
  const list = useWorkspaces((s) => s.list);
  const activeId = useWorkspaces((s) => s.activeId);
  const syncStatus = useSyncOffer((s) => s.status);
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useAccountCommands(signedIn);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);

  const shared = (
    <>
      <WorkspacesDialog />
      <SyncOfferToast />
    </>
  );

  if (pending && !signedIn) {
    return <div className="h-8 w-[74px] animate-pulse rounded-lg bg-white/5" aria-hidden />;
  }

  if (!signedIn) {
    return (
      <>
        <button
          onClick={() => openPrompt("manual")}
          className="h-8 shrink-0 whitespace-nowrap rounded-lg btn-primary px-3.5 text-[13px] font-semibold text-white phone:h-10"
        >
          Sign in
        </button>
        {shared}
      </>
    );
  }

  const close = () => setOpen(false);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-2 rounded-lg px-2 text-[13px] text-muted hover:bg-white/5 hover:text-text"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar />
        <span className="max-w-32 truncate phone:hidden">{name}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-9 z-50 w-72 sheet p-1.5"
        >
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <Avatar size={32} />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-text">{name}</div>
              <div className="truncate text-[12px] text-faint">{user?.email}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 pb-2 text-[11px] text-faint">
            {syncStatus === "saving" ? (
              <Loader2 size={11} className="animate-spin" />
            ) : syncStatus === "error" ? (
              <CloudOff size={11} className="text-down" />
            ) : (
              <Check size={11} className="text-up" />
            )}
            {syncStatus === "error" ? "Layout sync failed — reload to reconnect" : "Layout syncs across devices"}
          </div>
          <div className="my-1 h-px bg-line" />
          <div className="px-2.5 pb-1 pt-1.5 text-[12px] text-faint">Saved workspaces</div>
          {list.length === 0 && <div className="px-2.5 py-1.5 text-[12px] text-faint">None yet</div>}
          {list.slice(0, 6).map((w) => (
            <button
              key={w.id}
              role="menuitem"
              onClick={() => {
                close();
                void openWorkspace(w.id);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-text hover:bg-white/6"
            >
              <LayoutDashboard size={14} className={w.id === activeId ? "text-terra" : "text-muted"} />
              <span className="truncate">{w.name}</span>
            </button>
          ))}
          <MenuItem
            icon={<Save size={14} className="text-muted" />}
            onClick={() => {
              close();
              openWorkspacesDialog("save");
            }}
          >
            Save workspace…
          </MenuItem>
          {list.length > 0 && (
            <MenuItem
              icon={<FolderOpen size={14} className="text-muted" />}
              onClick={() => {
                close();
                openWorkspacesDialog("manage");
              }}
            >
              Manage workspaces…
            </MenuItem>
          )}
          <div className="my-1 h-px bg-line" />
          <MenuItem icon={<UserRound size={14} className="text-muted" />} onClick={() => (close(), openSettings("profile"))}>
            Profile
          </MenuItem>
          <MenuItem icon={<Settings size={14} className="text-muted" />} onClick={() => (close(), openSettings("chart"))}>
            Settings
          </MenuItem>
          <MenuItem
            icon={signingOut ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} className="text-muted" />}
            onClick={async () => {
              setSigningOut(true);
              await signOut().catch(() => {});
              setSigningOut(false);
              close();
            }}
          >
            Sign out
          </MenuItem>
        </div>
      )}
      {shared}
    </div>
  );
}

function MenuItem({ icon, onClick, children }: { icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-text hover:bg-white/6"
    >
      {icon}
      {children}
    </button>
  );
}
