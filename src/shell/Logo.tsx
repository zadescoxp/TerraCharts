export function Logo() {
  return (
    <div className="flex items-center gap-2 select-none">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
        <defs>
          <linearGradient id="tc-logo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0064e0" />
            <stop offset="0.5" stopColor="#1a7cff" />
            <stop offset="1" stopColor="#8b5cff" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="url(#tc-logo)" />
        <path d="M6 15.5 L10 11 L13 13.5 L18 7.5" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight">
        Terra<span className="text-muted">Charts</span>
      </span>
    </div>
  );
}
