export function Logo() {
  return (
    <div className="flex items-center gap-2 select-none">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="#ff6a3d" />
        <path d="M6 15.5 L10 11 L13 13.5 L18 7.5" stroke="#08090b" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight">
        Terra<span className="text-muted">Charts</span>
      </span>
    </div>
  );
}
