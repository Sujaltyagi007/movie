"use client";
import type { EpisodeLink } from "./types";
import { ControlBar } from "./control-bar";
import { useRouter } from "next/navigation";
import { VideoSurface } from "./video-surface";
import type { StreamSource } from "@/lib/streams";
import { useTouchGestures } from "./use-touch-gestures";
import { usePlayerControls } from "./use-player-controls";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHlsSource, type PendingSwitch } from "./use-hls-source";

const FRESH_URL_TTL_MS = 40_000;

function isSourceFresh(source: StreamSource): boolean {
  return Boolean(source.manifestUrl && source.resolvedAt && Date.now() - source.resolvedAt < FRESH_URL_TTL_MS);
}

export function WatchPlayer({ servers: initialServers, mediaKind, tmdbId, season, episode, mediaKey, title, prevEpisode, nextEpisode }: {
  readonly servers: readonly StreamSource[];
  readonly mediaKind?: "movie" | "tv";
  readonly tmdbId?: string;
  readonly season?: number;
  readonly episode?: number;
  readonly mediaKey?: string;
  readonly title?: string;
  readonly prevEpisode?: EpisodeLink | null;
  readonly nextEpisode?: EpisodeLink | null;
}) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSwitchRef = useRef<PendingSwitch | null>(null);
  const lastSwitchTargetRef = useRef<PendingSwitch | null>(null);
  const toggleSubtitlesRef = useRef<(() => boolean) | undefined>(undefined);
  const switchAbortRef = useRef<AbortController | null>(null);
  const manualSwitchRef = useRef(false);
  const liveRefreshedIdsRef = useRef<Set<string>>(new Set());

  const [serverList, setServerList] = useState<readonly StreamSource[]>(initialServers);
  const firstPlayable = initialServers.find((s) => s.manifestUrl.length > 0) ?? initialServers[0];
  const [activeServerId, setActiveServerId] = useState<string>(firstPlayable?.id ?? "");
  const [loadedSource, setLoadedSource] = useState<StreamSource | undefined>(
    firstPlayable?.manifestUrl ? firstPlayable : undefined,
  );
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    return () => switchAbortRef.current?.abort();
  }, []);

  const controls = usePlayerControls({
    videoRef, containerRef, mediaKey, title,
    onToggleSubtitles: () => toggleSubtitlesRef.current?.(),
  });

  const gestures = useTouchGestures({
    containerRef, videoRef,
    locked: controls.locked,
    currentTime: controls.currentTime,
    duration: controls.duration,
    volume: controls.volume,
    playbackRate: controls.playbackRate,
    skipInterval: controls.skipInterval,
    changeVolume: controls.changeVolume,
    skip: controls.skip,
    seekTo: controls.seekTo,
    togglePlay: controls.togglePlay,
    selectSpeed: controls.selectSpeed,
    scheduleHide: controls.scheduleHide,
    hideControls: controls.hideControls,
    controlsVisible: controls.controlsVisible,
  });

  const fetchFreshProvider = useCallback(
    async (providerId: string, signal: AbortSignal): Promise<readonly StreamSource[]> => {
      if (!mediaKind || !tmdbId || !providerId) return [];
      const qs = new URLSearchParams({ kind: mediaKind, id: tmdbId, provider: providerId });
      if (mediaKind === "tv") {
        qs.set("season", String(season ?? 1));
        qs.set("episode", String(episode ?? 1));
      }
      const res = await fetch(`/api/watch-source?${qs.toString()}`, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { readonly servers?: readonly StreamSource[] };
      return Array.isArray(data.servers) ? data.servers.filter((s) => Boolean(s.manifestUrl)) : [];
    },
    [episode, mediaKind, season, tmdbId],
  );

  const activateServer = useCallback(
    async (target: StreamSource, isManual: boolean, forceRefresh = false): Promise<void> => {
      switchAbortRef.current?.abort();
      manualSwitchRef.current = isManual;
      const video = videoRef.current;
      const snapshot: PendingSwitch = video && video.currentTime > 0 ? { time: video.currentTime, play: isManual ? !video.paused || controls.playing : !video.paused } : (pendingSwitchRef.current ?? lastSwitchTargetRef.current ?? { time: controls.currentTime, play: controls.playing });

      if (snapshot.time > 0 || snapshot.play) {
        controls.markResumed();
        pendingSwitchRef.current = snapshot;
        lastSwitchTargetRef.current = snapshot;
      }

      setActiveServerId(target.id);
      setErrorReason(null);
      controls.setFatalError(false);
      controls.setBuffering(true);

      const needsFetch = forceRefresh || !isSourceFresh(target);
      const providerKey = target.providerId ?? target.id.split("-")[0];

      if (!needsFetch && target.manifestUrl) {
        setLoadedSource(target);
        return;
      }

      if (!mediaKind || !tmdbId || !providerKey) {
        if (target.manifestUrl) {
          setLoadedSource(target);
          return;
        }
        controls.setBuffering(false);
        setErrorReason(`Server "${target.label}" is unavailable.`);
        controls.setFatalError(true);
        return;
      }

      if (video && !video.paused) { video.pause() }
      const controller = new AbortController();
      switchAbortRef.current = controller;
      const startIdx = serverList.findIndex((s) => s.id === target.id);
      const candidates = !isManual && startIdx >= 0 ? serverList.slice(startIdx) : [target];

      for (const candidate of candidates) {
        if (controller.signal.aborted) return;
        setActiveServerId(candidate.id);

        if (!forceRefresh && isSourceFresh(candidate) && candidate.manifestUrl) {
          pendingSwitchRef.current = snapshot;
          setLoadedSource(candidate);
          return;
        }

        const candProvider = candidate.providerId ?? candidate.id.split("-")[0];
        try {
          const freshList = candProvider ? await fetchFreshProvider(candProvider, controller.signal) : [];
          if (controller.signal.aborted) return;

          if (freshList.length > 0) {
            for (const item of freshList) liveRefreshedIdsRef.current.add(item.id);
            const chosen = freshList.find((s) => s.id === candidate.id) ?? freshList[0];

            setServerList((prev) => {
              const next: StreamSource[] = [];
              let replaced = false;
              for (const item of prev) {
                const itemProvider = item.providerId ?? item.id.split("-")[0];
                if (itemProvider === candProvider) {
                  if (!replaced) {
                    next.push(...freshList);
                    replaced = true;
                  }
                } else {
                  next.push(item);
                }
              }
              return replaced ? next : [...prev, ...freshList];
            });

            setActiveServerId(chosen.id);
            pendingSwitchRef.current = snapshot;
            setLoadedSource(chosen);
            return;
          }

          if (!forceRefresh && candidate.manifestUrl) {
            liveRefreshedIdsRef.current.add(candidate.id);
            pendingSwitchRef.current = snapshot;
            setLoadedSource(candidate);
            return;
          }
        } catch {
          if (controller.signal.aborted) return;
          if (!forceRefresh && candidate.manifestUrl) {
            pendingSwitchRef.current = snapshot;
            setLoadedSource(candidate);
            return;
          }
        }
      }

      controls.setBuffering(false);
      setErrorReason(`Server "${target.label}" is currently unavailable. Please select another server.`);
      controls.setFatalError(true);
    },
    [controls, fetchFreshProvider, mediaKind, serverList, tmdbId],
  );

  const activeServer = serverList.find((s) => s.id === activeServerId) ?? serverList[0];

  const hls = useHlsSource({
    videoRef,
    source: loadedSource,
    retryKey: controls.retryKey,
    pendingSwitchRef,
    onReady: () => {
      setErrorReason(null);
      controls.setBuffering(false);
      controls.setFatalError(false);
      lastSwitchTargetRef.current = null;
    },
    onFatal: (reason) => {
      const current = activeServer;
      // Only live-refresh if the URL was stale (not just resolved seconds ago)
      if (current && !isSourceFresh(current) && !liveRefreshedIdsRef.current.has(current.id) && mediaKind && tmdbId) {
        liveRefreshedIdsRef.current.add(current.id);
        void activateServer(current, manualSwitchRef.current, true);
        return;
      }

      // Auto-failover across servers when not an explicit user server pick
      if (!manualSwitchRef.current && current) {
        const curIdx = serverList.findIndex((s) => s.id === current.id);
        if (curIdx >= 0 && curIdx + 1 < serverList.length) {
          void activateServer(serverList[curIdx + 1], false, false);
          return;
        }
      }

      setErrorReason(
        manualSwitchRef.current && current
          ? `Server "${current.label}" failed (${reason ?? "stream unavailable"}). Try another server below.`
          : (reason ?? null),
      );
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

  const showControls = !controls.locked && (controls.controlsVisible || !controls.playing || controls.openMenu !== null || controls.fatalError);

  return (
    <div ref={containerRef} id="player" onMouseMove={controls.scheduleHide} onMouseLeave={() => {
      if (controls.playing && controls.openMenu === null) controls.hideControls();
    }} className={`group relative aspect-video w-full overflow-hidden bg-black text-white shadow-card select-none ${controls.fullscreen ? "rounded-none" : "rounded-2xl sm:rounded-[28px]"}`}>
      <VideoSurface videoRef={videoRef} title={title}
        activeServerLabel={serverList.length > 1 ? activeServer?.label : undefined}
        controlsVisible={showControls} onClick={controls.handleVideoTap}
        videoHandlers={controls.videoHandlers} playing={controls.playing}
        buffering={controls.buffering} fatalError={controls.fatalError}
        errorReason={errorReason} seekFeedback={controls.seekFeedback}
        showShortcuts={controls.showShortcuts}
        onToggleShortcuts={() => controls.setShowShortcuts((s) => !s)}
        onRetry={() => {
          if (activeServer) {
            void activateServer(activeServer, manualSwitchRef.current, true);
          } else {
            controls.retry()
          }
        }}
        onTogglePlay={controls.togglePlay}
        onSkip={controls.skip} nextEpisode={nextEpisode} prevEpisode={prevEpisode}
        upNextSeconds={upNextSeconds}
        onCancelUpNext={() => {
          controls.setEnded(false);
          setCountdown(5);
        }}
        skipInterval={controls.skipInterval} aspectMode={controls.aspectMode}
        locked={controls.locked} onToggleLock={controls.toggleLock}
        brightness={gestures.brightness} zoomScale={gestures.zoomScale}
        gestureFeedback={gestures.gestureFeedback} gestureHandlers={gestures.gestureHandlers}
      />
      {controls.openMenu !== null && !controls.locked && (
        <div className="fixed inset-0 z-20 bg-black/60 backdrop-blur-[2px] sm:bg-transparent sm:backdrop-blur-none" onPointerDown={() => {
          controls.setOpenMenu(null);
          controls.scheduleHide();
        }} aria-hidden="true" />
      )}
      <ControlBar visible={showControls} playing={controls.playing}
        currentTime={controls.currentTime} duration={controls.duration}
        bufferedEnd={controls.bufferedEnd} muted={controls.muted}
        volume={controls.volume} playbackRate={controls.playbackRate}
        fullscreen={controls.fullscreen} showRemaining={controls.showRemaining}
        onToggleRemaining={controls.toggleRemaining}
        audioTracks={hls.audioTracks} activeAudioId={hls.activeAudioId}
        subtitleTracks={hls.subtitleTracks} activeSubtitleId={hls.activeSubtitleId}
        qualityLevels={hls.qualityLevels} activeQualityId={hls.activeQualityId}
        servers={serverList} activeServerId={activeServer?.id ?? ""}
        onSelectServer={(id) => {
          const next = serverList.find((s) => s.id === id);
          if (next && (next.id !== activeServerId || controls.fatalError)) {
            const force = controls.fatalError && next.id === activeServerId;
            controls.flashSeek(`Server: ${next.label}`);
            void activateServer(next, true, force);
          }
        }}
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
        skipInterval={controls.skipInterval}
        onSelectSkipInterval={controls.setSkipInterval}
        aspectMode={controls.aspectMode}
        onSelectAspectMode={controls.setAspectMode}
        onToggleLock={controls.toggleLock}
      />
    </div>
  );
}
