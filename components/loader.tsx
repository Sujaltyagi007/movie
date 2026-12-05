type LoaderProps = { size?: "sm" | "md" | "lg"; label?: string; showLabel?: boolean; className?: string };

const DOT_SIZES = { sm: "size-1.5", md: "size-2", lg: "size-2.5" } as const;
const GAPS = { sm: "gap-1", md: "gap-1.5", lg: "gap-2" } as const;
const TEXT_SIZES = { sm: "text-xs", md: "text-sm", lg: "text-base" } as const;

export function Loader({ size = "md", label = "Loading", showLabel = false, className = "" }: LoaderProps) {
  return (
    <span role="status" aria-label={label} tabIndex={0} className={`group/loader inline-flex items-center outline-none ${GAPS[size]} ${className}`}>
      <span aria-hidden className="flex items-center gap-1">
        {[0, 1, 2].map((i) => (<span key={i} className={`loader-dot ani rounded-full bg-accent transition-transform duration-300 group-hover/loader:scale-125 group-focus-visible/loader:scale-125 ${DOT_SIZES[size]}`} style={{ animationDelay: `${i * 0.15}s` }} />))}
      </span>
      <span className={showLabel ? TEXT_SIZES[size] : "sr-only"}>{label}</span>
    </span>
  );
}
