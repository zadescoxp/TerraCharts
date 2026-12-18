import { FOLD_COLOR, FOLDS, FRONT_COLOR, FRONTS, WORD, WORD_HEIGHT, WORD_WIDTH } from "./brand";

export function LogoMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-3 -3 106 106" strokeWidth="1.2" strokeLinejoin="round" className={className} aria-hidden>
      <path d={FOLDS.join("")} fill={FOLD_COLOR} stroke={FOLD_COLOR} />
      <path d={FRONTS.join("")} fill={FRONT_COLOR} stroke={FRONT_COLOR} />
    </svg>
  );
}

/** The mark in six moving pieces, for the reveal and the loader. `name` picks their CSS. */
export function MarkPieces({ name, step, start = 0 }: { name: "splash" | "logo-loader"; step: number; start?: number }) {
  const at = (i: number) => ({ animationDelay: `${start + i * step}ms`, "--from": i % 2 ? "-70px" : "70px" }) as React.CSSProperties;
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
      <LogoMark size={30} />
      <svg height={27} viewBox={`0 -6 ${WORD_WIDTH} ${WORD_HEIGHT + 10}`} fill="currentColor" aria-hidden>
        {WORD.map(([d], i) => <path key={i} d={d} />)}
      </svg>
    </div>
  );
}
