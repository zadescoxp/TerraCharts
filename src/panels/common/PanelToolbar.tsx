"use client";

import { ChevronDown } from "lucide-react";
import { LINK_CHANNELS, type LinkChannel, useWorkspace } from "@/core/workspace";
import type { Instrument } from "@/core/types";
import { AssetLogo } from "@/data/logos";
import { usePalette } from "@/shell/palette";

const CH_COLOR: Record<LinkChannel, string> = {
  terra: "var(--color-terra)",
  teal: "var(--color-teal)",
  violet: "var(--color-violet)",
  amber: "var(--color-amber)",
};

/** Link-channel dot: click to cycle the panel's colour channel. */
export function ChannelDot({ channel, onChange }: { channel: LinkChannel; onChange: (c: LinkChannel) => void }) {
  return (
    <button
      title={`Linked to ${channel} group — click to change`}
      onClick={() => onChange(LINK_CHANNELS[(LINK_CHANNELS.indexOf(channel) + 1) % LINK_CHANNELS.length])}
      className="flex size-6 items-center justify-center rounded-md phone:hidden hover:bg-white/5"
    >
      <span className="size-2.5 rounded-full" style={{ background: CH_COLOR[channel] }} />
    </button>
  );
}

/** Instrument button that opens the Cmd+K picker and writes to the panel's channel. */
export function InstrumentButton({
  channel,
  kinds,
  inst,
  onPick,
}: {
  channel: LinkChannel;
  kinds?: Instrument["kind"][];
  inst?: Instrument;
  /** Instead of the usual change to the channel. */
  onPick?: (i: Instrument) => void;
}) {
  const pickInstrument = usePalette((s) => s.pickInstrument);
  const set = useWorkspace((s) => s.setChannelInstrument);
  return (
    <button
      onClick={() => pickInstrument(onPick ?? ((i) => set(channel, i.id)), kinds)}
      className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[13px] font-semibold phone:h-10 phone:text-[14px] hover:bg-white/5"
    >
      {inst ? (
        <>
          <AssetLogo inst={inst} size={18} />
          {inst.label}
          <span className="text-[11px] font-normal capitalize text-muted">{inst.venue}</span>
        </>
      ) : (
        <span className="text-muted">Select market</span>
      )}
      <ChevronDown size={13} className="text-faint" />
    </button>
  );
}

export function Toolbar({ children }: { children: React.ReactNode }) {
  return <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5 phone:h-12 phone:overflow-x-auto phone:px-2 phone:*:shrink-0">{children}</div>;
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className={`h-6 rounded-md px-1.5 text-[12px] phone:h-9 phone:px-2.5 ${o === value ? "bg-white/8 text-text" : "text-muted hover:text-text"}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}
