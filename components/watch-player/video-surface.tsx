import Link from "next/link";
import { Fragment, type RefObject } from "react";
import { AlertCircle, HelpCircle, Loader2, Pause, Play, RotateCcw, RotateCw, SkipForward, X } from "lucide-react";
import type { EpisodeLink } from "./types";

const SHORTCUTS = [
  ["Space / K", "Play or pause"],
  ["J / L or ← / →", "Seek ±10 seconds"],
  ["↑ / ↓", "Volume ±10%"],
  ["0 – 9", "Jump to 0% – 90%"],
  ["< / >", "Playback speed"],
  ["C", "Toggle subtitles"],
  ["M", "Mute / unmute"],
  ["F", "Fullscreen"],
  ["P", "Picture-in-Picture"],
] as const;

export function VideoSurface({
  videoRef, title, activeServerLabel, controlsVisible,
  onClick, videoHandlers, playing, buffering, fatalError, errorReason,
  seekFeedback, showShortcuts, onToggleShortcuts, onRetry, onTogglePlay, onSkip,
  nextEpisode, upNextSeconds, onCancelUpNext,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  title?: string;
  activeServerLabel?: string;
  controlsVisible: boolean;
  onClick: (e: React.MouseEvent<HTMLVideoElement>) => void;
  videoHandlers: Record<string, (e: React.SyntheticEvent<HTMLVideoElement>) => void>;
  playing: boolean; buffering: boolean; fatalError: boolean; errorReason?: string | null;
  seekFeedback: string | null;
  showShortcuts: boolean;
  onToggleShortcuts: () => void;
  onRetry: () => void; onTogglePlay: () => void;
  onSkip: (delta: number) => void;
  nextEpisode?: EpisodeLink | null;
  upNextSeconds: number | null;
  onCancelUpNext: () => void;
}) {
  return (
    <Fragment>
      <video ref={videoRef} playsInline preload="auto" onClick={onClick} {...videoHandlers} className="h-full w-full cursor-pointer bg-black object-contain" />

      {(title || activeServerLabel) && (
        <div className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/35 to-transparent px-3 pt-3 pb-8 transition-opacity duration-200 sm:px-4 sm:pt-3.5 ${controlsVisible ? "opacity-100" : "opacity-0"}`}>
          <div className="flex min-w-0 items-center gap-2">
            {title && <p className="truncate text-xs font-medium text-white/95 drop-shadow sm:text-sm">{title}</p>}
            {activeServerLabel && (
              <span className="shrink-0 rounded-full border border-white/15 bg-black/50 px-2 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur">
                {activeServerLabel}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onToggleShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="pointer-events-auto hidden size-7 shrink-0 items-center justify-center rounded-full bg-black/45 text-white/75 backdrop-blur transition hover:bg-white/20 hover:text-white sm:inline-flex"
          >
            <HelpCircle className="size-3.5" />
          </button>
        </div>
      )}

      {buffering && !fatalError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
          <Loader2 className="size-10 animate-spin text-white/90" />
        </div>
      )}

      {seekFeedback !== null && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/70 px-4 py-1.5 font-mono text-sm font-semibold text-white backdrop-blur">
            {seekFeedback}
          </span>
        </div>
      )}

      {fatalError && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/80 p-4 text-center">
          <AlertCircle className="size-9 text-amber-400" />
          <p className="text-sm font-medium">Playback interrupted</p>
          {errorReason && <p className="max-w-sm text-xs text-white/70">{errorReason}</p>}
          <button type="button" onClick={onRetry} className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-white/90">
            Retry
          </button>
        </div>
      )}

      {!buffering && !fatalError && upNextSeconds === null && !showShortcuts && (
        <div className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-6 transition-opacity duration-200 sm:hidden ${controlsVisible || !playing ? "opacity-100" : "opacity-0"}`}>
          <button type="button" onClick={() => onSkip(-10)} aria-label="Back 10 seconds" className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md active:scale-95">
            <RotateCcw className="size-5" />
          </button>
          <button type="button" onClick={onTogglePlay} aria-label={playing ? "Pause video" : "Play video"} className="pointer-events-auto flex size-14 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md active:scale-95">
            {playing ? <Pause className="size-6 fill-current" /> : <Play className="size-6 translate-x-0.5 fill-current" />}
          </button>
          <button type="button" onClick={() => onSkip(10)} aria-label="Forward 10 seconds" className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md active:scale-95">
            <RotateCw className="size-5" />
          </button>
        </div>
      )}

      {!playing && !buffering && !fatalError && upNextSeconds === null && !showShortcuts && (
        <button type="button" onClick={onTogglePlay} aria-label="Play video" className="absolute inset-0 m-auto hidden size-16 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:scale-105 hover:bg-white/25 sm:flex">
          <Play className="size-7 translate-x-0.5 fill-current" />
        </button>
      )}

      {nextEpisode && upNextSeconds !== null && !fatalError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4">
          <div className="flex max-w-xs flex-col items-center gap-2 rounded-2xl border border-white/15 bg-neutral-900/95 p-3.5 text-center shadow-2xl sm:gap-3 sm:p-5">
            <p className="text-[11px] font-semibold tracking-wider text-amber-300 uppercase">
              Up Next in {upNextSeconds}s
            </p>
            <p className="text-sm font-medium text-white">{nextEpisode.label}</p>
            <div className="mt-1 flex items-center gap-2">
              <Link href={nextEpisode.href} className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-white/90">
                <SkipForward className="size-3.5 fill-current" /> Play Next
              </Link>
              <button type="button" onClick={onCancelUpNext} className="rounded-full border border-white/20 px-3.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10">
                Stay
              </button>
            </div>
          </div>
        </div>
      )}

      {showShortcuts && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onToggleShortcuts}>
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-neutral-900/95 p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold tracking-wider text-white/70 uppercase">Keyboard Shortcuts</p>
              <button type="button" onClick={onToggleShortcuts} aria-label="Close shortcuts" className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white">
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              {SHORTCUTS.map(([keys, desc]) => (
                <div key={keys} className="flex items-center justify-between gap-4 py-0.5">
                  <span className="text-white/75">{desc}</span>
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">{keys}</kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Fragment>
  );
}
