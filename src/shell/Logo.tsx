import { MARK, WORD, WORD_WIDTH } from "./brand";

/** Slanted slices of the mark: [top, height, side it slides in from]. */
export const SLICES = [[-4, 21, 1], [17, 12, -1], [29, 17, 1], [46, 12, -1], [58, 20, 1], [78, 26, -1]] as const;

export function LogoMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-2 -2 104 104" className={className} aria-hidden>
      <MarkGradient id="tc-logo" />
      <path d={MARK} fill="url(#tc-logo)" stroke="url(#tc-logo)" strokeWidth="2.6" strokeLinejoin="round" />
    </svg>
  );
}

export function MarkGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="30" y1="98" x2="95" y2="4">
        <stop stopColor="#1a6dff" />
        <stop offset="1" stopColor="#8fc0ff" />
      </linearGradient>
    </defs>
  );
}

export function Logo() {
  return (
    <div role="img" aria-label="TerraCharts" className="flex shrink-0 select-none items-center gap-2 pl-1">
      <LogoMark size={22} />
      <svg height={13} viewBox={`0 -6 ${WORD_WIDTH} 110`} fill="currentColor" aria-hidden>
        {WORD.map((d, i) => <path key={i} d={d} />)}
      </svg>
    </div>
  );
}
