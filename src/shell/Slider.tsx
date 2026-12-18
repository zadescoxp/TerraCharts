"use client";

/**
 * Labelled slider. The bar fills from `origin` (zero for a ± range, otherwise the
 * low end). Double-click the bar, or click the value, to go back to the origin.
 * Looks live in app/globals.css under "slider".
 */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  origin = min,
  format = String,
  onChange,
  className = "w-36",
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  origin?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  className?: string;
}) {
  const at = (v: number) => (max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0);
  const [a, b] = [at(origin), at(value)].sort((x, y) => x - y);
  return (
    <label className="flex items-center gap-2.5 text-[12px] text-muted">
      {label && <span className="whitespace-nowrap">{label}</span>}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(origin)}
        style={{ "--from": a, "--to": b, "--origin": at(origin) } as React.CSSProperties}
        className={`slider ${origin > min ? "slider-origin" : ""} ${className}`}
      />
      <button
        type="button"
        disabled={value === origin}
        onClick={() => onChange(origin)}
        title={value === origin ? undefined : `Reset ${label.toLowerCase()}`}
        className="num min-w-14 rounded-md px-1.5 py-0.5 text-left text-text enabled:bg-white/6 enabled:hover:bg-white/10"
      >
        {format(value)}
      </button>
    </label>
  );
}
