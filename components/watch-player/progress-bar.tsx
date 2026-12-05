import { useState } from "react";
import { formatTime } from "./utils";

export function ProgressBar({ currentTime, duration, bufferedEnd, onSeek }: {
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  onSeek: (time: number) => void;
}) {
  const [hoverSeek, setHoverSeek] = useState<{ readonly time: number; readonly pct: number } | null>(null);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  const updatePreview = (el: HTMLDivElement, clientX: number): void => {
    if (duration <= 0) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.min(100, Math.max(0, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    setHoverSeek({ time: (pct / 100) * duration, pct });
  };

  return (
    <div
      className="relative mb-1.5 flex h-9 touch-none items-center sm:mb-2 sm:h-6"
      onPointerDown={(e) => updatePreview(e.currentTarget, e.clientX)}
      onPointerMove={(e) => updatePreview(e.currentTarget, e.clientX)}
      onPointerUp={() => setHoverSeek(null)}
      onPointerCancel={() => setHoverSeek(null)}
      onPointerLeave={() => setHoverSeek(null)}
    >
      {hoverSeek !== null && (
        <span className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/85 px-1.5 py-0.5 font-mono text-[11px] text-white shadow" style={{ left: `${hoverSeek.pct}%` }}>
          {formatTime(hoverSeek.time)}
        </span>
      )}
      <div className="relative h-1.5 w-full rounded-full bg-white/25 transition-all group-hover:h-2">
        <div className="absolute inset-y-0 left-0 rounded-full bg-white/40" style={{ width: `${bufferedPct}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-amber-400" style={{ width: `${progressPct}%` }} />
        <div className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400 shadow sm:size-3.5" style={{ left: `${progressPct}%` }} />
      </div>
      <input type="range" min={0} max={duration || 0} step={0.5} value={currentTime} aria-label="Seek" onChange={(e) => onSeek(Number(e.target.value))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </div>
  );
}
