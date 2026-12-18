"use client";

import { useId } from "react";
import { MARK } from "./brand";
import { MarkGradient, SLICES } from "./Logo";

/**
 * The opening reveal's mark as a loop, for a window that is waiting for data.
 * It fades in after a moment so quick loads do not flash. `fill` centres it in
 * the space it is given. Motion lives in app/globals.css under "logo loader".
 */
export function LogoLoader({ size = 44, fill = true, label = "Loading" }: { size?: number; fill?: boolean; label?: string }) {
  const id = useId().replace(/[^\w-]/g, "");
  const paint = { fill: `url(#${id})`, stroke: `url(#${id})`, strokeWidth: 2.6, strokeLinejoin: "round" } as const;
  return (
    <div role="status" aria-label={label} className={`logo-loader ${fill ? "h-full min-h-0 w-full" : ""}`}>
      <svg width={size} height={size} viewBox="-2 -2 104 104" className="overflow-visible" aria-hidden>
        <MarkGradient id={id} />
        <defs>
          {SLICES.map(([y, h], i) => (
            <clipPath key={i} id={`${id}-${i}`}>
              <path d={`M-8 ${y}H112L108 ${y + h}H-12Z`} />
            </clipPath>
          ))}
        </defs>
        <path d={MARK} className="logo-loader-wire" />
        <g className="logo-loader-jolt">
          {SLICES.map(([, , side], i) => (
            <g
              key={i}
              clipPath={`url(#${id}-${i})`}
              className="logo-loader-slice"
              style={{ animationDelay: `${i * 45}ms`, "--from": `${side * (34 + i * 6)}px` } as React.CSSProperties}
            >
              <path d={MARK} {...paint} />
            </g>
          ))}
          <path d={MARK} {...paint} className="logo-loader-solid" />
        </g>
        <path d="M-30 80L2 54L30 22L34 35L59 10L61 25L99 2L128 -16" pathLength={1} className="logo-loader-sweep" />
      </svg>
    </div>
  );
}
