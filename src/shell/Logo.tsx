/** The mark: a T whose crossbar climbs like a price line. Also in app/icon.svg. */
export function LogoMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>
        <linearGradient id="tc-logo" gradientUnits="userSpaceOnUse" x1="8" y1="21" x2="20" y2="3">
          <stop stopColor="#1a6dff" />
          <stop offset="1" stopColor="#8fc0ff" />
        </linearGradient>
      </defs>
      <path d="M3 12.9V8.5L21 2.5v4.4l-6.7 2.23V21.5H9.7V10.67Z" fill="url(#tc-logo)" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex select-none items-center gap-2 pl-1">
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">TerraCharts</span>
    </div>
  );
}
