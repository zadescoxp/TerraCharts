import { useId } from "react";
import { BANDS, FOLD_HEAT, FOLDS, FRONTS, HOT, SMALL_BANDS, WORD, WORD_HEIGHT, WORD_WIDTH } from "./brand";

const FRONT = FRONTS.join(""), FOLD = FOLDS.join(""), ALL = FRONT + FOLD;

/** Warm bands around the mark, with sensor cells where they fade out. Give it a 12 unit margin. */
export function MarkGlow({ className = "", delay }: { className?: string; delay?: (fromInside: number) => number }) {
  const id = useId();
  const at = (i: number) => (delay ? { animationDelay: `${delay(i)}ms` } : undefined);
  return (
    <g strokeLinejoin="round">
      <defs>
        <pattern id={`${id}c`} width="2.6" height="2.6" patternUnits="userSpaceOnUse">
          <rect x="0.5" y="0.5" width="1.5" height="1.5" rx="0.3" fill="none" stroke="#2f8bff" strokeWidth="0.5" />
        </pattern>
        <filter id={`${id}s`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2" /></filter>
        <filter id={`${id}b`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.1" /></filter>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="-12" y="-12" width="124" height="124">
          <path d={ALL} fill="#fff" stroke="#fff" strokeWidth="16" filter={`url(#${id}s)`} />
        </mask>
      </defs>
      <rect x="-12" y="-12" width="124" height="124" fill={`url(#${id}c)`} mask={`url(#${id}m)`} className={className && `${className} ${className}-cells`} style={at(BANDS.length)} />
      <g filter={`url(#${id}b)`}>
        {BANDS.map(([reach, color], i) => (
          <path key={color} d={ALL} fill={color} stroke={color} strokeWidth={reach * 2} className={className} style={at(BANDS.length - 1 - i)} />
        ))}
      </g>
    </g>
  );
}

export function LogoMark({ size = 20, className }: { size?: number; className?: string }) {
  const id = useId();
  const large = size >= 60;
  return (
    <svg width={size} height={size} viewBox={large ? "-12 -12 124 124" : "-5 -5 110 110"} strokeLinejoin="round" className={className} aria-hidden>
      <linearGradient id={id}>{FOLD_HEAT.map((c, i) => <stop key={c} offset={i / 2} stopColor={c} />)}</linearGradient>
      {large ? <MarkGlow /> : SMALL_BANDS.map(([reach, color]) => <path key={color} d={ALL} fill={color} stroke={color} strokeWidth={reach * 2} />)}
      <path d={FOLD} fill={`url(#${id})`} stroke={`url(#${id})`} strokeWidth="0.6" />
      <path d={FRONT} fill={HOT} stroke={HOT} strokeWidth="0.6" />
    </svg>
  );
}

/** The mark in six moving pieces, for the reveal and the loader. `name` picks their CSS, which heats them up. */
export function MarkPieces({ name, step, start = 0 }: { name: "splash" | "logo-loader"; step: number; start?: number }) {
  const at = (i: number) => ({ animationDelay: `${start + i * step}ms`, "--from": i % 2 ? "-70px" : "70px", "--to": FOLD_HEAT[i] }) as React.CSSProperties;
  return (
    <g strokeWidth="1.2" strokeLinejoin="round">
      {FOLDS.map((d, i) => <path key={i} d={d} className={`${name}-fold`} style={at(i)} />)}
      {FRONTS.map((d, i) => <path key={i} d={d} className={`${name}-front`} style={at(i)} />)}
    </g>
  );
}

export function Logo() {
  return (
    <div role="img" aria-label="TerraCharts" className="flex shrink-0 select-none items-center gap-2 pl-1">
      <LogoMark size={34} />
      <svg height={27} viewBox={`0 -6 ${WORD_WIDTH} ${WORD_HEIGHT + 10}`} fill="currentColor" aria-hidden>
        {WORD.map(([d], i) => <path key={i} d={d} />)}
      </svg>
    </div>
  );
}
