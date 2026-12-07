export function BufferSpinner({ className = "size-12" }: { className?: string }) {
  return (
    <svg className={`${className} animate-spin drop-shadow`} viewBox="0 0 50 50" fill="none">
      <defs>
        <linearGradient id="buffer-spinner-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fbbf24" stopOpacity="0" />
          <stop offset="55%" stopColor="#fbbf24" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fff7ed" stopOpacity="1" />
        </linearGradient>
      </defs>
      <circle cx="25" cy="25" r="20" stroke="white" strokeOpacity="0.12" strokeWidth="5" />
      <circle
        cx="25"
        cy="25"
        r="20"
        stroke="url(#buffer-spinner-gradient)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray="78 148"
      />
    </svg>
  );
}
