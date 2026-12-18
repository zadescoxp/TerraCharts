"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, Trash2 } from "lucide-react";
import { gate, useEntitlements } from "@/core/entitlements";
import { listStrategies, removeStrategy, type SavedStrategy } from "@/options/client/strategies";
import { LogoLoader } from "@/shell/LogoLoader";

const WIDTH = 260;

/** "Open" button and its list. The list is portalled: the toolbar clips overflow. */
export function SavedMenu({ onOpen }: { onOpen: (s: SavedStrategy) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = () => setAt(null);
  return (
    <>
      <button
        ref={button}
        aria-expanded={!!at}
        onClick={() => {
          if (at) return close();
          if (!gate("options-strategy")) return;
          const r = button.current!.getBoundingClientRect();
          setAt({ x: Math.max(8, Math.min(r.right, window.innerWidth - 8) - WIDTH), y: r.bottom + 4 });
        }}
        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-white/5 hover:text-text"
      >
        <FolderOpen size={12} /> Open
      </button>
      {at && createPortal(<List at={at} button={button} onOpen={onOpen} close={close} />, document.body)}
    </>
  );
}

function List({ at, button, onOpen, close }: {
  at: { x: number; y: number };
  button: React.RefObject<HTMLButtonElement | null>;
  onOpen: (s: SavedStrategy) => void;
  close: () => void;
}) {
  const userId = useEntitlements((s) => s.user?.id);
  const box = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<SavedStrategy[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let alive = true;
    listStrategies(userId)
      .then((l) => alive && setItems(l))
      .catch((e: Error) => alive && setError(`Could not load saved strategies: ${e.message}`));
    return () => {
      alive = false;
    };
  }, [userId]);

  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !button.current?.contains(t)) closeRef.current();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    const resize = () => closeRef.current();
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
    };
  }, [button]);

  const remove = async (s: SavedStrategy) => {
    try {
      await removeStrategy(s, userId);
      setItems((l) => l?.filter((x) => x !== s));
      setError(undefined);
    } catch (e) {
      setError(`Could not delete “${s.name}”: ${(e as Error).message}`);
    }
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Saved strategies"
      style={{ left: at.x, top: at.y, width: WIDTH }}
      className="fixed z-[90] max-h-[60vh] overflow-y-auto rounded-lg border border-line-strong bg-overlay p-1 text-[12px] shadow-2xl"
    >
      {error && <p role="alert" className="px-2 py-1.5 text-[11px] text-down">{error}</p>}
      {!items && !error && <div className="py-3"><LogoLoader size={28} label="Loading strategies" /></div>}
      {items?.length === 0 && <p className="px-2 py-1.5 text-[11px] text-faint">No saved strategies yet</p>}
      {items?.map((s) => (
        <div key={`${s.where}:${s.id}`} className="group flex items-center rounded-md hover:bg-white/5">
          <button className="min-w-0 flex-1 px-2 py-1.5 text-left" onClick={() => { onOpen(s); close(); }}>
            <span className="block truncate">{s.name}</span>
            <span className="text-[11px] text-faint">
              {s.base} · {s.legs.length} {s.legs.length === 1 ? "leg" : "legs"}{userId && s.where === "browser" ? " · this browser only" : ""}
            </span>
          </button>
          <button
            aria-label={`Delete ${s.name}`}
            className="px-2 py-1.5 text-faint opacity-0 phone:opacity-100 hover:text-down focus-visible:opacity-100 group-hover:opacity-100"
            onClick={() => void remove(s)}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
