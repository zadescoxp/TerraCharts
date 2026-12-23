"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { isPhone } from "@/core/phone";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function IconBtn({
  title,
  active,
  disabled,
  onClick,
  children,
  className,
  size = "md",
}: {
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  children: ReactNode;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "flex shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-30",
        size === "sm" ? "size-6 phone:size-8" : "size-7 phone:size-10",
        active ? "bg-terra-soft text-terra" : "text-muted hover:bg-white/6 hover:text-text",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Divider({ vertical }: { vertical?: boolean }) {
  return vertical ? <div className="my-1 h-px w-5 bg-line" /> : <div className="mx-1 h-4 w-px bg-line" />;
}

/** Click-outside popover anchored to its trigger (absolute, inside a relative parent). */
export function Popover({
  open,
  onClose,
  children,
  className,
  anchor,
  room = 360,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** When given, render fixed next to this rect (via portal) so scroll containers can't clip it. */
  anchor?: Pick<DOMRect, "right" | "top"> | null;
  /** Height kept free below an anchored menu. */
  room?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // defer so the opening click doesn't close it
    const t = setTimeout(() => document.addEventListener("mousedown", down), 0);
    document.addEventListener("keydown", key);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, onClose]);
  if (!open) return null;
  const cls = cx(
    "z-[90] rounded-lg border border-line-strong bg-overlay p-1 shadow-[0_16px_48px_rgba(0,0,0,0.55)]",
    anchor ? "fixed" : "absolute",
    className,
  );
  // On a phone, menus come up from the bottom, where nothing can cut them off.
  if (isPhone()) {
    return createPortal(
      <div className="fixed inset-0 z-[90] flex items-end bg-black/55">
        <div ref={ref} className="max-h-[75dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t border-line-strong bg-overlay p-2 pb-[calc(12px+env(safe-area-inset-bottom))] [&_button]:min-h-11 [&_button]:text-[14px]">
          {children}
        </div>
      </div>,
      document.body,
    );
  }
  if (anchor && typeof document !== "undefined") {
    const top = Math.max(8, Math.min(anchor.top, window.innerHeight - room));
    return createPortal(
      <div ref={ref} className={cls} style={{ left: anchor.right + 6, top }}>
        {children}
      </div>,
      document.body,
    );
  }
  return (
    <div ref={ref} className={cls}>
      {children}
    </div>
  );
}

export function MenuItem({
  children,
  onClick,
  active,
  right,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
  right?: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cx(
        "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px]",
        active ? "bg-white/8 text-text" : "text-muted hover:bg-white/5 hover:text-text",
      )}
    >
      {children}
      {right && <span className="ml-auto flex items-center gap-1 text-[11px] text-faint">{right}</span>}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2 pb-1 pt-2 text-[11px] font-medium text-faint">{children}</div>;
}

/** Centered modal rendered into body. */
export function Modal({
  open,
  onClose,
  title,
  children,
  width = 560,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  width?: number;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    // The market search may be open on top and takes Escape first.
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[105] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label={typeof title === "string" ? title : undefined}
        className="flex max-h-[86vh] w-full flex-col overflow-hidden rounded-2xl border border-line-strong bg-overlay shadow-2xl"
        style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center border-b border-line px-4">
          <div className="text-[14px] font-semibold">{title}</div>
          <button onClick={onClose} className="ml-auto text-faint hover:text-text" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="flex shrink-0 items-center gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Btn({
  children,
  onClick,
  primary,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "h-8 rounded-lg px-3 text-[12px] font-medium",
        primary ? "btn-primary" : "border border-line-strong text-muted hover:text-text",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Swatch({ color, active, onClick }: { color: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      title={color}
      onClick={onClick}
      className={cx("size-5 rounded-full border", active ? "border-text" : "border-transparent")}
      style={{ background: color }}
    />
  );
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  step,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <input
      type="number"
      value={Number.isFinite(value) ? value : ""}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(v)) onChange(v);
      }}
      className="num h-8 w-24 rounded-md border border-line-strong bg-surface px-2 text-[12px] outline-none focus:border-terra"
    />
  );
}
