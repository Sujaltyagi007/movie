export function PlayerPlaceholder({ label = "Preparing your stream" }: { label?: string }) {
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black text-white shadow-card sm:rounded-[28px]">
      <div aria-hidden className="player-aurora absolute inset-0" />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-6">
        <div className="relative grid size-14 place-items-center sm:size-16">
          <span aria-hidden className="player-spinner absolute inset-0 rounded-full" />
          <span aria-hidden className="player-pulse-core absolute inset-0 rounded-full bg-white/15" />
        </div>

        <p role="status" className="text-sm font-medium text-white/80 sm:text-base">
          {label}
          <span aria-hidden className="player-ellipsis">
            <span>.</span><span>.</span><span>.</span>
          </span>
        </p>
      </div>
    </div>
  );
}
