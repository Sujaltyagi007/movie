"use client";
import type { EpisodeLink } from "./types";
import { ControlBar } from "./control-bar";
import { useRouter } from "next/navigation";
import { VideoSurface } from "./video-surface";
import type { StreamSource } from "@/lib/streams";
import { useEffect, useRef, useState } from "react";
import { usePlayerControls } from "./use-player-controls";
import { useHlsSource, type PendingSwitch } from "./use-hls-source";

export function WatchPlayer({ servers, mediaKey, title, prevEpisode, nextEpisode }: {
  readonly servers: readonly StreamSource[];
  readonly mediaKey?: string; readonly title?: string;
  readonly prevEpisode?: EpisodeLink | null; readonly nextEpisode?: EpisodeLink | null;
}) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSwitchRef = useRef<PendingSwitch | null>(null);
  const toggleSubtitlesRef = useRef<(() => boolean) | undefined>(undefined);
  const [serverIdx, setServerIdx] = useState(0);
  const primary = servers[serverIdx] ?? servers[0];
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(5);

  const controls = usePlayerControls({ videoRef, containerRef, mediaKey, title, onToggleSubtitles: () => toggleSubtitlesRef.current?.() });

  const hls = useHlsSource({
    videoRef, source: primary, retryKey: controls.retryKey, pendingSwitchRef,
    onReady: () => { setErrorReason(null); controls.setBuffering(false); controls.setFatalError(false); },
    onFatal: (reason) => {
      if (serverIdx + 1 < servers.length) {
        const video = videoRef.current;
        if (video && video.currentTime > 0) { pendingSwitchRef.current = { time: video.currentTime, play: !video.paused }; }
        setServerIdx((idx) => idx + 1);
        return;
      }
      setErrorReason(reason ?? null);
      controls.setBuffering(false);
      controls.setFatalError(true);
    },
  });
  useEffect(() => {
    toggleSubtitlesRef.current = hls.toggleSubtitles;
  }, [hls.toggleSubtitles]);

  const upNextActive = controls.ended && Boolean(nextEpisode);
  const upNextSeconds = upNextActive ? countdown : null;

  useEffect(() => {
    if (!upNextActive || !nextEpisode) return;
    let remaining = 5;
    const id = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(id);
        router.push(nextEpisode.href);
        return;
      }
      setCountdown(remaining);
    }, 1000);
    return () => clearInterval(id);
  }, [upNextActive, nextEpisode, router]);

  const showControls = controls.controlsVisible || !controls.playing || controls.openMenu !== null;

  return (
    <div ref={containerRef} id="player" onMouseMove={controls.scheduleHide} onTouchStart={controls.scheduleHide} onMouseLeave={() => { if (controls.playing && controls.openMenu === null) controls.hideControls(); }} className="group relative aspect-video w-full overflow-hidden rounded-2xl bg-black text-white shadow-card select-none sm:rounded-[28px]">
      <VideoSurface videoRef={videoRef} title={title}
        activeServerLabel={servers.length > 1 ? primary?.label : undefined}
        controlsVisible={showControls} onClick={controls.handleVideoTap}
        videoHandlers={controls.videoHandlers}
        playing={controls.playing}
        buffering={controls.buffering}
        fatalError={controls.fatalError}
        errorReason={errorReason}
        seekFeedback={controls.seekFeedback}
        showShortcuts={controls.showShortcuts}
        onToggleShortcuts={() => controls.setShowShortcuts((s) => !s)}
        onRetry={controls.retry}
        onTogglePlay={controls.togglePlay}
        onSkip={controls.skip}
        nextEpisode={nextEpisode}
        upNextSeconds={upNextSeconds}
        onCancelUpNext={() => { controls.setEnded(false); setCountdown(5); }}
      />
      {controls.openMenu !== null && (<div className="fixed inset-0 z-30 bg-black/40 sm:bg-transparent" onPointerDown={() => { controls.setOpenMenu(null); controls.scheduleHide(); }} aria-hidden="true" />)}
      <ControlBar visible={showControls} playing={controls.playing}
        currentTime={controls.currentTime} duration={controls.duration}
        bufferedEnd={controls.bufferedEnd} muted={controls.muted}
        volume={controls.volume} playbackRate={controls.playbackRate}
        fullscreen={controls.fullscreen} showRemaining={controls.showRemaining}
        onToggleRemaining={controls.toggleRemaining} audioTracks={hls.audioTracks}
        activeAudioId={hls.activeAudioId} subtitleTracks={hls.subtitleTracks}
        activeSubtitleId={hls.activeSubtitleId} qualityLevels={hls.qualityLevels}
        activeQualityId={hls.activeQualityId} servers={servers} activeServerId={primary?.id ?? ""}
        onSelectServer={(id) => {
          const nextIdx = servers.findIndex((s) => s.id === id);
          if (nextIdx >= 0 && nextIdx !== serverIdx) {
            const video = videoRef.current;
            pendingSwitchRef.current = video ? { time: video.currentTime, play: !video.paused } : null;
            setErrorReason(null);
            controls.setFatalError(false);
            controls.setBuffering(true);
            controls.flashSeek(`Server: ${servers[nextIdx].label}`);
            setServerIdx(nextIdx);
          }
        }}
        prevEpisode={prevEpisode}
        nextEpisode={nextEpisode}
        openMenu={controls.openMenu}
        setOpenMenu={controls.setOpenMenu}
        onTogglePlay={controls.togglePlay}
        onSkip={controls.skip}
        onSeek={controls.seekTo}
        onToggleMute={controls.toggleMute}
        onChangeVolume={controls.changeVolume}
        onSelectAudio={hls.selectAudio}
        onSelectSubtitle={hls.selectSubtitle}
        onSelectSpeed={controls.selectSpeed}
        onSelectQuality={hls.selectQuality}
        onTogglePiP={controls.togglePiP}
        onToggleFullscreen={controls.toggleFullscreen}
      />
    </div>
  );
}
