"use client";

import { isPhone } from "@/core/phone";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, LayoutDashboard, Loader2, Pencil, Save, Search, Trash2, X } from "lucide-react";
import {
  closeWorkspacesDialog,
  deleteWorkspace,
  openWorkspace,
  overwriteWorkspace,
  renameWorkspace,
  saveWorkspaceAs,
  useWorkspaces,
  workspaceErrorMessage,
  type WorkspacesDialogMode,
} from "./workspaces";
import { LogoLoader } from "@/shell/LogoLoader";

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
};

export function WorkspacesDialog() {
  const dialog = useWorkspaces((s) => s.dialog);
  return dialog ? <WorkspacesBody key={dialog} dialog={dialog} /> : null;
}

function WorkspacesBody({ dialog }: { dialog: WorkspacesDialogMode }) {
  const { list, loaded, activeId, error } = useWorkspaces();
  const [tab, setTab] = useState<"save" | "list">(dialog === "save" ? "save" : "list");
  const [name, setName] = useState(
    () => `Workspace ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
  );
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (tab === "save") nameRef.current?.select();
  }, [tab]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? list.filter((w) => w.name.toLowerCase().includes(s)) : list;
  }, [list, q]);

  const active = list.find((w) => w.id === activeId);

  const run = async (key: string, fn: () => Promise<unknown>, close = false) => {
    setBusy(key);
    setLocalErr(null);
    try {
      await fn();
      if (close) closeWorkspacesDialog();
    } catch (e) {
      setLocalErr(workspaceErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const err = localErr ?? error;

  return (
    <div
      className="fixed inset-0 z-[105] flex items-start justify-center bg-black/55 pt-[14vh] backdrop-blur-[2px]"
      onMouseDown={closeWorkspacesDialog}
      onKeyDown={(e) => e.key === "Escape" && closeWorkspacesDialog()}
    >
      <div
        role="dialog"
        aria-label="Workspaces"
        className="w-[520px] max-w-[92vw] overflow-hidden rounded-2xl border border-line-strong bg-overlay shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1 border-b border-line px-3 pt-3">
          {(
            [
              ["list", "My workspaces"],
              ["save", "Save current"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`-mb-px border-b-2 px-3 pb-2.5 text-[13px] ${
                tab === id ? "border-terra text-text" : "border-transparent text-muted hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
          <button
            onClick={closeWorkspacesDialog}
            className="mb-2 ml-auto rounded-md p-1 text-faint hover:bg-white/5 hover:text-text"
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        {tab === "save" ? (
          <form
            className="p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void run("save", () => saveWorkspaceAs(name), true);
            }}
          >
            <label className="text-[12px] text-muted" htmlFor="ws-name">
              Name
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="ws-name"
                ref={nameRef}
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-line bg-surface px-3 text-[13px] outline-none focus:border-terra/60"
              />
              <button
                type="submit"
                disabled={!name.trim() || !!busy}
                className="flex h-9 items-center gap-1.5 rounded-lg btn-primary px-3.5 text-[13px] font-semibold text-white disabled:opacity-50"
              >
                {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Save new
              </button>
            </div>
            {/* A phone holds no arrangement, so updating from one would flatten the saved windows. */}
            {active && !isPhone() && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void run("overwrite", () => overwriteWorkspace(active.id), true)}
                className="mt-3 flex w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-left text-[13px] text-muted hover:border-line-strong hover:text-text"
              >
                {busy === "overwrite" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                Update “{active.name}” with the current layout
              </button>
            )}
            <p className="mt-3 text-[12px] text-faint">
              Saves windows, their settings and link-channel markets. Your current layout also syncs automatically.
            </p>
            {err && <p className="mt-3 text-[12px] text-down">{err}</p>}
          </form>
        ) : (
          <div>
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search size={14} className="text-faint" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filtered[0]) void run(filtered[0].id, () => openWorkspace(filtered[0].id), true);
                }}
                placeholder="Search workspaces…"
                className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
              />
            </div>
            <div className="max-h-[360px] overflow-y-auto p-1.5">
              {!loaded && (
                <div className="py-8">
                  <LogoLoader size={36} label="Loading workspaces" />
                </div>
              )}
              {loaded && !filtered.length && (
                <div className="px-4 py-8 text-center text-[13px] text-faint">
                  {list.length ? "No matches" : "No saved workspaces yet."}
                  {!list.length && (
                    <button onClick={() => setTab("save")} className="mt-2 block w-full text-terra hover:underline">
                      Save the current layout
                    </button>
                  )}
                </div>
              )}
              {filtered.map((w) => (
                <div
                  key={w.id}
                  className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-white/5"
                >
                  <LayoutDashboard size={15} className={w.id === activeId ? "text-terra" : "text-muted"} />
                  {editing?.id === w.id ? (
                    <form
                      className="flex flex-1 gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (editing.name.trim())
                          void run(w.id, () => renameWorkspace(w.id, editing.name)).then(() => setEditing(null));
                      }}
                    >
                      <input
                        autoFocus
                        value={editing.name}
                        maxLength={80}
                        onChange={(e) => setEditing({ id: w.id, name: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.stopPropagation();
                            setEditing(null);
                          }
                        }}
                        className="h-7 flex-1 rounded-md border border-line bg-surface px-2 text-[13px] outline-none focus:border-terra/60"
                      />
                      <button type="submit" className="rounded-md px-2 text-[12px] text-terra hover:bg-white/5">
                        Rename
                      </button>
                    </form>
                  ) : (
                    <button
                      className="flex min-w-0 flex-1 items-baseline gap-2 text-left"
                      onClick={() => void run(w.id, () => openWorkspace(w.id), true)}
                      title="Open"
                    >
                      <span className="truncate text-text">{w.name}</span>
                      <span className="shrink-0 text-[11px] text-faint">{ago(w.updatedAt)}</span>
                    </button>
                  )}
                  {busy === w.id && <Loader2 size={13} className="animate-spin text-faint" />}
                  {editing?.id !== w.id &&
                    (confirmDel === w.id ? (
                      <span className="flex items-center gap-1">
                        <button
                          onClick={() => void run(w.id, () => deleteWorkspace(w.id)).then(() => setConfirmDel(null))}
                          className="rounded-md bg-down-soft px-2 py-0.5 text-[12px] text-down"
                        >
                          Delete
                        </button>
                        <button
                          onClick={() => setConfirmDel(null)}
                          className="rounded-md px-2 py-0.5 text-[12px] text-muted hover:text-text"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <span className="flex items-center opacity-0 phone:opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          onClick={() => setEditing({ id: w.id, name: w.name })}
                          className="rounded-md p-1.5 text-faint hover:bg-white/5 hover:text-text"
                          aria-label={`Rename ${w.name}`}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => setConfirmDel(w.id)}
                          className="rounded-md p-1.5 text-faint hover:bg-white/5 hover:text-down"
                          aria-label={`Delete ${w.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </span>
                    ))}
                </div>
              ))}
            </div>
            {err && <p className="border-t border-line px-4 py-2.5 text-[12px] text-down">{err}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
