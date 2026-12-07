import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { Lock } from "lucide-react";

const TRACK_WIDTH = 176;
const HANDLE_SIZE = 32;
const MAX_DRAG = TRACK_WIDTH - HANDLE_SIZE;
const UNLOCK_THRESHOLD = 0.82;

export function SlideToUnlock({ onUnlock }: { onUnlock: () => void }) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [startX, setStartX] = useState(0);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setStartX(e.clientX - offset);
    setDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragging) return;
    e.stopPropagation();
    setOffset(Math.min(MAX_DRAG, Math.max(0, e.clientX - startX)));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    setDragging(false);
    if (offset >= MAX_DRAG * UNLOCK_THRESHOLD) onUnlock();
    else setOffset(0);
  };

  return (
    <div
      className="absolute top-2.5 left-1/2 z-30 -translate-x-1/2 select-none sm:top-3"
      style={{ width: TRACK_WIDTH }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
    >
      <div className="relative flex h-8 items-center overflow-hidden rounded-full border border-white/15 bg-black/50 backdrop-blur-md">
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-medium tracking-wide text-white/55 transition-opacity"
          style={{ opacity: Math.max(0, 1 - offset / (MAX_DRAG * 0.6)) }}
        >
          Slide to unlock
        </span>
        <div
          role="slider"
          aria-label="Slide to unlock controls"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((offset / MAX_DRAG) * 100)}
          tabIndex={0}
          className="absolute top-0.5 left-0.5 flex size-7 touch-none items-center justify-center rounded-full bg-white text-black shadow active:scale-95"
          style={{ transform: `translateX(${offset}px)`, transition: dragging ? "none" : "transform 200ms ease" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") onUnlock();
          }}
        >
          <Lock className="size-3.5" />
        </div>
      </div>
    </div>
  );
}
