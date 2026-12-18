"use client";

import { useState } from "react";
import { INDICATOR_BY_NAME, defaultParams } from "@/charting/catalog";
import { SWATCHES } from "@/charting/palette";
import type { IndicatorState } from "./types";
import { Btn, Modal, NumberField, Popover, Swatch, cx } from "./ui";

export interface LineInfo {
  title: string;
  color: string;
}

/** Inputs, line colours, pane and visibility for one indicator. */
export function IndicatorSettings({
  ind,
  lines,
  onClose,
  onApply,
}: {
  ind: IndicatorState | null;
  lines: LineInfo[];
  onClose: () => void;
  onApply: (patch: Partial<IndicatorState>) => void;
}) {
  // Parent remounts this with a new key per indicator, so props seed state once.
  const def = ind ? INDICATOR_BY_NAME[ind.name] : undefined;
  const [params, setParams] = useState<number[]>(() => (ind ? (ind.params ?? defaultParams(ind.name) ?? []) : []));
  const [colors, setColors] = useState<string[]>(() => lines.map((l, i) => ind?.colors?.[i] ?? l.color));
  const [pane, setPane] = useState<"main" | "sub">(() => ind?.pane ?? "sub");
  const [picker, setPicker] = useState<number | null>(null);

  if (!ind) return null;
  const inputs = def?.inputs ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      title={def?.title ?? ind.name}
      width={420}
      footer={
        <>
          <Btn
            onClick={() => {
              setParams(defaultParams(ind.name) ?? []);
              setColors(lines.map((l) => l.color));
            }}
          >
            Defaults
          </Btn>
          <div className="flex-1" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            primary
            onClick={() => {
              onApply({ params: inputs.length ? params : undefined, colors: colors.length ? colors : undefined, pane });
              onClose();
            }}
          >
            Apply
          </Btn>
        </>
      }
    >
      <div className="space-y-5 p-4">
        {inputs.length > 0 && (
          <section>
            <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-faint">Inputs</div>
            <div className="space-y-2">
              {inputs.map((inp, i) => (
                <label key={inp.label} className="flex items-center justify-between gap-3 text-[12px] text-muted">
                  {inp.label}
                  <NumberField
                    value={params[i] ?? inp.default}
                    min={inp.min}
                    max={inp.max}
                    step={inp.step}
                    onChange={(v) => setParams((p) => Object.assign([...p], { [i]: v }))}
                  />
                </label>
              ))}
            </div>
          </section>
        )}
        {lines.length > 0 && (
          <section>
            <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-faint">Style</div>
            <div className="space-y-2">
              {lines.map((l, i) => (
                <div key={i} className="relative flex items-center justify-between text-[12px] text-muted">
                  {l.title.replace(/[:\s]+$/, "") || `Line ${i + 1}`}
                  <button
                    type="button"
                    onClick={() => setPicker(picker === i ? null : i)}
                    className="flex h-7 items-center gap-2 rounded-md border border-line-strong px-2"
                  >
                    <span className="size-3.5 rounded-full" style={{ background: colors[i] }} />
                    <span className="num text-[11px]">{colors[i]}</span>
                  </button>
                  <Popover open={picker === i} onClose={() => setPicker(null)} className="right-0 top-8 grid w-[132px] grid-cols-5 gap-1.5 p-2">
                    {SWATCHES.map((c) => (
                      <Swatch key={c} color={c} active={c === colors[i]} onClick={() => setColors((cs) => Object.assign([...cs], { [i]: c }))} />
                    ))}
                    <input
                      type="color"
                      value={colors[i]?.startsWith("#") ? colors[i] : "#ffffff"}
                      onChange={(e) => setColors((cs) => Object.assign([...cs], { [i]: e.target.value }))}
                      className="col-span-5 mt-1 h-6 w-full cursor-pointer rounded border-0 bg-transparent"
                    />
                  </Popover>
                </div>
              ))}
            </div>
          </section>
        )}
        <section>
          <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-faint">Placement</div>
          <div className="flex gap-1">
            {(["main", "sub"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPane(p)}
                className={cx(
                  "h-8 flex-1 rounded-lg border text-[12px]",
                  pane === p ? "border-terra bg-terra-soft text-text" : "border-line-strong text-muted hover:text-text",
                )}
              >
                {p === "main" ? "On price pane" : "Own pane"}
              </button>
            ))}
          </div>
        </section>
      </div>
    </Modal>
  );
}
