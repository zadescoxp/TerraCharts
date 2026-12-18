"use client";

import { useState, useSyncExternalStore } from "react";
import {
  ChevronRight, Cloud, Eye, EyeOff, Lock, LockOpen, Magnet, MousePointer2, Redo2, Repeat, Trash2Icon, Undo2,
} from "lucide-react";
import { useEntitlements } from "@/core/entitlements";
import type { DrawingManager, Magnet as MagnetMode } from "@/charting/drawings";
import { TOOL_GROUPS, type ToolGroup } from "@/charting/tools";
import { IconBtn, Divider, Popover, cx } from "./ui";

const MAGNET_NEXT: Record<MagnetMode, MagnetMode> = { off: "weak", weak: "strong", strong: "off" };

/** Left vertical drawing toolbar: tool groups with flyouts, plus drawing state toggles. */
export function DrawingToolbar({
  dm,
  lastByGroup,
  onLastByGroup,
}: {
  dm: DrawingManager;
  lastByGroup: Record<string, string>;
  onLastByGroup: (group: string, toolId: string) => void;
}) {
  const st = useSyncExternalStore(dm.subscribe, dm.getState, dm.getState);
  const [flyout, setFlyout] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [confirm, setConfirm] = useState<DOMRect | null>(null);
  const signedIn = useEntitlements((s) => s.signedIn);

  const pick = (g: ToolGroup, toolId: string) => {
    onLastByGroup(g.id, toolId);
    setFlyout(null);
    dm.startTool(st.activeTool === toolId ? null : toolId);
  };

  return (
    <div className="flex w-10 shrink-0 phone:w-12 flex-col items-center gap-0.5 overflow-y-auto overflow-x-visible border-r border-line py-1.5 [scrollbar-width:none]">
      <IconBtn title="Cursor (Esc)" active={!st.activeTool} onClick={() => dm.startTool(null)}>
        <MousePointer2 size={15} />
      </IconBtn>
      <Divider vertical />
      {TOOL_GROUPS.map((g) => {
        const active = g.tools.find((t) => t.id === st.activeTool);
        const tool = active ?? g.tools.find((t) => t.id === lastByGroup[g.id]) ?? g.tools[0];
        const groupActive = !!active;
        const Icon = tool.icon;
        return (
          <div key={g.id} className="group/tool relative">
            <IconBtn
              title={`${tool.label}${tool.key ? ` (${tool.key})` : ""}`}
              active={groupActive}
              onClick={() => pick(g, tool.id)}
            >
              <Icon size={15} />
            </IconBtn>
            {g.tools.length > 1 && <button
              type="button"
              aria-label={`More ${g.label.toLowerCase()} tools`}
              onClick={(e) => {
                const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                setFlyout(flyout?.id === g.id ? null : { id: g.id, rect });
              }}
              onContextMenu={(e) => e.preventDefault()}
              className="absolute -right-1 bottom-0 flex h-3 w-2.5 items-center justify-center text-faint opacity-0 hover:text-text group-hover/tool:opacity-100 phone:h-4 phone:w-3.5 phone:opacity-100"
            >
              <ChevronRight size={9} />
            </button>}
            <Popover open={flyout?.id === g.id} anchor={flyout?.rect} onClose={() => setFlyout(null)} className="w-56">
              <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-faint">{g.label}</div>
              {g.tools.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-label={t.label}
                  aria-keyshortcuts={t.key}
                  onClick={() => pick(g, t.id)}
                  className={cx(
                    "flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-[12px]",
                    st.activeTool === t.id ? "bg-terra-soft text-terra" : "text-muted hover:bg-white/5 hover:text-text",
                  )}
                >
                  <t.icon size={14} />
                  {t.label}
                  {t.key && <kbd className="ml-auto text-[11px] text-faint">{t.key}</kbd>}
                </button>
              ))}
            </Popover>
          </div>
        );
      })}
      <Divider vertical />
      <IconBtn
        title={`Magnet: ${st.magnet} (snaps to OHLC)`}
        active={st.magnet !== "off"}
        onClick={() => dm.setMagnet(MAGNET_NEXT[st.magnet])}
      >
        <span className="relative">
          <Magnet size={15} />
          {st.magnet === "strong" && <span className="absolute -right-1 -top-1 size-1.5 rounded-full bg-terra" />}
        </span>
      </IconBtn>
      <IconBtn title="Keep using the same tool" active={st.stayInDrawMode} onClick={() => dm.setStayInDrawMode(!st.stayInDrawMode)}>
        <Repeat size={15} />
      </IconBtn>
      <IconBtn title={st.locked ? "Unlock all drawings" : "Lock all drawings"} active={st.locked} onClick={() => dm.setLocked(!st.locked)}>
        {st.locked ? <Lock size={15} /> : <LockOpen size={15} />}
      </IconBtn>
      <IconBtn title={st.hidden ? "Show drawings" : "Hide all drawings"} active={st.hidden} onClick={() => dm.setHidden(!st.hidden)}>
        {st.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
      </IconBtn>
      <div className="relative">
        <IconBtn
          title="Remove all drawings"
          disabled={!st.count}
          onClick={(e) => setConfirm((e.currentTarget as HTMLElement).getBoundingClientRect())}
        >
          <Trash2Icon size={15} />
        </IconBtn>
        <Popover open={!!confirm} anchor={confirm} onClose={() => setConfirm(null)} className="w-52 p-2">
          <div className="text-[12px] text-muted">
            Remove all {st.count} drawing{st.count === 1 ? "" : "s"} on this market? You can undo.
          </div>
          <div className="mt-2 flex justify-end gap-1.5">
            <button className="h-7 rounded-md px-2 text-[12px] text-muted hover:text-text" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="h-7 rounded-md bg-down/90 px-2 text-[12px] font-medium text-white"
              onClick={() => {
                dm.removeAll();
                setConfirm(null);
              }}
            >
              Remove
            </button>
          </div>
        </Popover>
      </div>
      <Divider vertical />
      <IconBtn title="Undo (⌘Z)" disabled={!st.canUndo} onClick={dm.undo}>
        <Undo2 size={15} />
      </IconBtn>
      <IconBtn title="Redo (⌘⇧Z)" disabled={!st.canRedo} onClick={dm.redo}>
        <Redo2 size={15} />
      </IconBtn>
      <IconBtn
        title={signedIn ? "Drawings sync across devices" : "Sync drawings across devices (sign in)"}
        active={signedIn}
        onClick={() => !signedIn && useEntitlements.getState().openPrompt("drawing-sync")}
      >
        <Cloud size={15} />
      </IconBtn>
    </div>
  );
}
