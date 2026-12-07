import Link from "next/link";
import { Fragment, type RefObject } from "react";
import { formatTime, type AspectMode } from "./utils";
import type { EpisodeLink, GestureFeedback } from "./types";
import { SlideToUnlock } from "./slide-to-unlock";
import { BufferSpinner } from "./buffer-spinner";
import { AlertCircle, HelpCircle, Lock, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Sun, Volume2, X, Zap } from "lucide-react";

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

const ASPECT_CLASS: Record<AspectMode, string> = {
  contain: "object-contain",
  fill: "object-fill",
  cover: "object-cover",
  zoom: "object-cover",
};

export function VideoSurface({
  videoRef, title, activeServerLabel, controlsVisible,
  onClick, videoHandlers, playing, buffering, fatalError, errorReason,
  seekFeedback, showShortcuts, onToggleShortcuts, onRetry, onTogglePlay, onSkip,
  nextEpisode, prevEpisode, upNextSeconds, onCancelUpNext,
  skipInterval, aspectMode, locked, onToggleLock, brightness, zoomScale, gestureFeedback, gestureHandlers,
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
  prevEpisode?: EpisodeLink | null;
  upNextSeconds: number | null;
  onCancelUpNext: () => void;
  skipInterval: number;
  aspectMode: AspectMode;
  locked: boolean;
  onToggleLock: () => void;
  brightness: number;
  zoomScale: number;
  gestureFeedback: GestureFeedback | null;
  gestureHandlers: Record<string, (e: React.TouchEvent<HTMLDivElement>) => void>;
}) {
  return (
    <Fragment>
      <div className="absolute inset-0 touch-none" {...gestureHandlers} >
        <video ref={videoRef} playsInline preload="auto" onClick={locked ? undefined : onClick} {...videoHandlers} style={{ filter: `brightness(${brightness})`, transform: zoomScale !== 1 ? `scale(${zoomScale})` : undefined }} className={`h-full w-full bg-black transition-[filter] ${locked ? "" : "cursor-pointer"} ${ASPECT_CLASS[aspectMode]}`} />
      </div>

      {locked && <SlideToUnlock onUnlock={onToggleLock} />}

      {!locked && gestureFeedback !== null && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 font-mono text-sm font-semibold text-white backdrop-blur">
            {gestureFeedback.kind === "volume" && (<><Volume2 className="size-4" /> {Math.round(gestureFeedback.value * 100)}%</>)}
            {gestureFeedback.kind === "brightness" && (<><Sun className="size-4" /> {Math.round(gestureFeedback.value * 100)}%</>)}
            {gestureFeedback.kind === "speed" && (<><Zap className="size-4" /> {gestureFeedback.value}x</>)}
            {gestureFeedback.kind === "seek" && (
              <span>
                {gestureFeedback.delta >= 0 ? "+" : ""}{Math.round(gestureFeedback.delta)}s · {formatTime(gestureFeedback.target)}
              </span>
            )}
          </div>
        </div>
      )}

      {!locked && (
        <div className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/35 to-transparent px-2.5 pt-2.5 pb-6 transition-opacity duration-200 sm:px-4 sm:pt-3.5 sm:pb-8 ${controlsVisible ? "opacity-100" : "opacity-0"}`}>
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {title && <p className="truncate text-xs font-medium text-white/95 drop-shadow sm:text-sm">{title}</p>}
            {activeServerLabel && (
              <span className="shrink-0 rounded-full border border-white/15 bg-black/50 px-2 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur">
                {activeServerLabel}
              </span>
            )}
          </div>
          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            {prevEpisode && (
              <Link href={prevEpisode.href} title={`Previous: ${prevEpisode.label}`} aria-label={`Previous episode: ${prevEpisode.label}`} className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/45 text-white/75 backdrop-blur transition hover:bg-white/20 hover:text-white">
                <SkipBack className="size-3.5" />
              </Link>
            )}
            {nextEpisode && (
              <Link href={nextEpisode.href} title={`Next: ${nextEpisode.label}`} aria-label={`Next episode: ${nextEpisode.label}`} className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/45 text-white/75 backdrop-blur transition hover:bg-white/20 hover:text-white sm:hidden">
                <SkipForward className="size-3.5" />
              </Link>
            )}
            <button type="button" onClick={onToggleLock} aria-label="Lock controls" title="Lock screen" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/45 text-white/75 backdrop-blur transition hover:bg-white/20 hover:text-white sm:hidden">
              <Lock className="size-3.5" />
            </button>
            <button type="button" onClick={onToggleShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className="hidden size-7 shrink-0 items-center justify-center rounded-full bg-black/45 text-white/75 backdrop-blur transition hover:bg-white/20 hover:text-white sm:inline-flex" >
              <HelpCircle className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {buffering && !fatalError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
          <BufferSpinner />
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
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/80 p-4 pb-16 text-center">
          <AlertCircle className="size-9 text-amber-400" />
          <p className="text-sm font-medium">Playback interrupted</p>
          {errorReason && <p className="max-w-sm text-xs text-white/70">{errorReason}</p>}
          <button type="button" onClick={onRetry} className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-white/90">
            Retry
          </button>
        </div>
      )}

      {!locked && !buffering && !fatalError && upNextSeconds === null && !showShortcuts && (
        <div className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-5 pb-6 transition-opacity duration-200 sm:hidden ${controlsVisible || !playing ? "opacity-100" : "opacity-0"}`}>
          <button type="button" onClick={() => onSkip(-skipInterval)} aria-label={`Back ${skipInterval} seconds`} className="pointer-events-auto flex size-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md active:scale-95">
            <RotateCcw className="size-4" />
          </button>
          <button type="button" onClick={onTogglePlay} aria-label={playing ? "Pause video" : "Play video"} className="pointer-events-auto flex size-12 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md active:scale-95">
            {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 translate-x-0.5 fill-current" />}
          </button>
          <button type="button" onClick={() => onSkip(skipInterval)} aria-label={`Forward ${skipInterval} seconds`} className="pointer-events-auto flex size-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md active:scale-95">
            <RotateCw className="size-4" />
          </button>
        </div>
      )}

      {!locked && !playing && !buffering && !fatalError && upNextSeconds === null && !showShortcuts && (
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
