import { FOLDS, FRONTS, RIDGE } from "./brand";
import { MarkPieces } from "./Logo";

/**
 * The opening reveal's mark as a loop, for a window that is waiting for data.
 * It fades in after a moment so quick loads do not flash. `fill` centres it in
 * the space it is given. Motion lives in app/globals.css under "logo loader".
 */
export function LogoLoader({ size = 44, fill = true, label = "Loading" }: { size?: number; fill?: boolean; label?: string }) {
  return (
    <div role="status" aria-label={label} className={`logo-loader ${fill ? "h-full min-h-0 w-full" : ""}`}>
      <svg width={size} height={size} viewBox="-3 -3 106 106" className="overflow-visible" aria-hidden>
        <path d={FOLDS.join("") + FRONTS.join("")} className="logo-loader-wire" />
        <g className="logo-loader-jolt">
          <MarkPieces name="logo-loader" step={90} />
        </g>
        <path d={RIDGE} pathLength={1} className="logo-loader-sweep" />
      </svg>
    </div>
  );
}
