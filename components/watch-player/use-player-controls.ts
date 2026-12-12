import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { MenuKey } from "./types";
import { SPEEDS, readPrefs, readResume, writePrefs, writeResume, formatTime, type AspectMode } from "./utils";

export function usePlayerControls({ videoRef, containerRef, mediaKey, title, onToggleSubtitles }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  mediaKey?: string;
  title?: string;
  onToggleSubtitles?: () => boolean | undefined;
}) {
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ readonly time: number; readonly x: number } | null>(null);
  const lastSavedAtRef = useRef(0);
  const resumedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [fatalError, setFatalError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenuState] = useState<MenuKey | null>(null);
  const openMenuRef = useRef<MenuKey | null>(null);
  const setOpenMenu = useCallback((next: MenuKey | null): void => {
    openMenuRef.current = next;
    setOpenMenuState(next);
  }, []);
  const [showRemaining, setShowRemaining] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [locked, setLocked] = useState(false);
  const [skipInterval, setSkipIntervalState] = useState<number>(() => readPrefs().skipInterval ?? 10);
  const [aspectMode, setAspectModeState] = useState<AspectMode>(() => readPrefs().aspectMode ?? "contain");
  const toggleSubtitlesRef = useRef(onToggleSubtitles);
  useEffect(() => {
    toggleSubtitlesRef.current = onToggleSubtitles;
  }, [onToggleSubtitles]);

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    hideTimerRef.current = setTimeout(() => {
      if (openMenuRef.current !== null) return;
      if (videoRef.current && !videoRef.current.paused) {
        setControlsVisible(false);
      }
    }, 3000);
  }, [videoRef]);

  const hideControls = useCallback(() => setControlsVisible(false), []);

  const flashSeek = useCallback((label: string) => {
    setSeekFeedback(label);
    setTimeout(() => setSeekFeedback((prev) => (prev === label ? null : prev)), 700);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    const onFsChange = (): void => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const isFs =
        doc.fullscreenElement === containerRef.current ||
        doc.webkitFullscreenElement === containerRef.current;
      setFullscreen(isFs);
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };
      if (isFs) void orientation?.lock?.("landscape").catch(() => undefined);
      else orientation?.unlock?.();
    };
    const onWebkitBegin = (): void => setFullscreen(true);
    const onWebkitEnd = (): void => setFullscreen(false);

    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    video?.addEventListener("webkitbeginfullscreen", onWebkitBegin);
    video?.addEventListener("webkitendfullscreen", onWebkitEnd);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      video?.removeEventListener("webkitbeginfullscreen", onWebkitBegin);
      video?.removeEventListener("webkitendfullscreen", onWebkitEnd);
      if (hideTimerRef.current !== null) clearTimeout(hideTimerRef.current);
      if (bufferTimerRef.current !== null) clearTimeout(bufferTimerRef.current);
    };
  }, [containerRef, videoRef]);

  const togglePlay = useCallback((): void => {
    const video = videoRef.current;
    if (video === null) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
    scheduleHide();
  }, [videoRef, scheduleHide]);

  const skip = useCallback((delta: number): void => {
    const video = videoRef.current;
    if (video === null) return;
    const max = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(max, Math.max(0, video.currentTime + delta));
    flashSeek(delta > 0 ? `+${delta}s` : `${delta}s`);
    scheduleHide();
  }, [videoRef, flashSeek, scheduleHide]);

  const seekTo = useCallback((time: number): void => {
    const video = videoRef.current;
    if (video === null) return;
    video.currentTime = time;
    setCurrentTime(time);
    setEnded(false);
    setOpenMenu(null);
    scheduleHide();
  }, [videoRef, scheduleHide, setOpenMenu]);

  const toggleMute = useCallback((): void => {
    const video = videoRef.current;
    if (video === null) return;
    const next = !video.muted;
    video.muted = next;
    setMuted(next);
    writePrefs({ muted: next });
    flashSeek(next ? "Muted" : `Vol ${Math.round(video.volume * 100)}%`);
  }, [videoRef, flashSeek]);

  const changeVolume = useCallback((val: number): void => {
    const video = videoRef.current;
    if (video === null) return;
    const clamped = Math.round(Math.min(1, Math.max(0, val)) * 100) / 100;
    video.volume = clamped;
    video.muted = clamped === 0;
    setVolume(clamped);
    setMuted(clamped === 0);
    writePrefs({ volume: clamped, muted: clamped === 0 });
  }, [videoRef]);

  const selectSpeed = useCallback((rate: number): void => {
    if (videoRef.current !== null) videoRef.current.playbackRate = rate;
    setPlaybackRate(rate);
    writePrefs({ playbackRate: rate });
    setOpenMenu(null);
  }, [videoRef, setOpenMenu]);

  const stepSpeed = useCallback((dir: -1 | 1): void => {
    const idx = SPEEDS.findIndex((r) => r >= playbackRate - 0.001);
    const base = idx < 0 ? SPEEDS.indexOf(1) : idx;
    const next = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, base + dir))];
    selectSpeed(next);
    flashSeek(`${next}x`);
  }, [playbackRate, selectSpeed, flashSeek]);

  const toggleFullscreen = useCallback((): void => {
    const el = containerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void }) | null;
    const video = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
      webkitDisplayingFullscreen?: boolean;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (el === null) return;

    if (doc.fullscreenElement === el) {
      void doc.exitFullscreen().catch(() => undefined);
      return;
    }
    if (doc.webkitFullscreenElement === el && doc.webkitExitFullscreen) {
      void Promise.resolve(doc.webkitExitFullscreen()).catch(() => undefined);
      return;
    }
    if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
      try { video.webkitExitFullscreen(); } catch { }
      return;
    }

    if (typeof el.requestFullscreen === "function") {
      void el.requestFullscreen().catch(() => {
        try { video?.webkitEnterFullscreen?.(); } catch { }
      });
    } else if (typeof el.webkitRequestFullscreen === "function") {
      try { void Promise.resolve(el.webkitRequestFullscreen()).catch(() => undefined); } catch { }
    } else if (typeof video?.webkitEnterFullscreen === "function") {
      try { video.webkitEnterFullscreen(); } catch { }
    }
  }, [containerRef, videoRef]);

  const togglePiP = useCallback((): void => {
    const video = videoRef.current;
    if (video === null) return;
    if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => undefined);
    else if (document.pictureInPictureEnabled) void video.requestPictureInPicture().catch(() => undefined);
  }, [videoRef]);

  const setSkipInterval = useCallback((seconds: number): void => {
    setSkipIntervalState(seconds);
    writePrefs({ skipInterval: seconds });
  }, []);

  const setAspectMode = useCallback((mode: AspectMode): void => {
    setAspectModeState(mode);
    writePrefs({ aspectMode: mode });
  }, []);

  const toggleLock = useCallback((): void => {
    setLocked((l) => !l);
    setOpenMenu(null);
  }, [setOpenMenu]);

  const retry = useCallback((): void => {
    setFatalError(false);
    setBuffering(true);
    setRetryKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (locked) return;

      const k = e.key.toLowerCase();
      if (e.key === " " || k === "k") { e.preventDefault(); togglePlay(); }
      else if (e.key === "ArrowLeft" || k === "j") { e.preventDefault(); skip(-skipInterval); }
      else if (e.key === "ArrowRight" || k === "l") { e.preventDefault(); skip(skipInterval); }
      else if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.min(1, (videoRef.current?.volume ?? volume) + 0.1);
        changeVolume(next);
        flashSeek(`Vol ${Math.round(next * 100)}%`);
        scheduleHide();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.max(0, (videoRef.current?.volume ?? volume) - 0.1);
        changeVolume(next);
        flashSeek(next === 0 ? "Muted" : `Vol ${Math.round(next * 100)}%`);
        scheduleHide();
      } else if (/^[0-9]$/.test(e.key) && videoRef.current && Number.isFinite(videoRef.current.duration)) {
        e.preventDefault();
        const pct = Number(e.key) / 10;
        const t = videoRef.current.duration * pct;
        seekTo(t);
        flashSeek(`${Number(e.key) * 10}%`);
        scheduleHide();
      } else if (e.key === "<" || e.key === ",") { e.preventDefault(); stepSpeed(-1); }
      else if (e.key === ">" || e.key === ".") { e.preventDefault(); stepSpeed(1); }
      else if (k === "c") {
        const enabled = toggleSubtitlesRef.current?.();
        if (enabled !== undefined) flashSeek(enabled ? "CC On" : "CC Off");
      } else if (k === "p") { togglePiP(); }
      else if (k === "m") { toggleMute(); }
      else if (k === "f") { toggleFullscreen(); }
      else if (e.key === "?") { setShowShortcuts((s) => !s); }
      else if (e.key === "Escape") { setOpenMenu(null); setShowShortcuts(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [changeVolume, flashSeek, locked, scheduleHide, seekTo, setOpenMenu, skip, skipInterval, stepSpeed, toggleFullscreen, toggleMute, togglePiP, togglePlay, videoRef, volume]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({ title: title ?? "Reelio" });
    ms.setActionHandler("play", () => void videoRef.current?.play().catch(() => undefined));
    ms.setActionHandler("pause", () => videoRef.current?.pause());
    ms.setActionHandler("seekbackward", () => skip(-skipInterval));
    ms.setActionHandler("seekforward", () => skip(skipInterval));
    ms.setActionHandler("seekto", (details) => {
      if (videoRef.current !== null && typeof details.seekTime === "number") videoRef.current.currentTime = details.seekTime;
    });
    return () => {
      ms.setActionHandler("play", null);
      ms.setActionHandler("pause", null);
      ms.setActionHandler("seekbackward", null);
      ms.setActionHandler("seekforward", null);
      ms.setActionHandler("seekto", null);
    };
  }, [skip, skipInterval, title, videoRef]);

  const handleVideoTap = useCallback((e: React.MouseEvent<HTMLVideoElement>): void => {
    if (locked) return;
    const now = Date.now();
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const prev = lastTapRef.current;

    if (prev !== null && now - prev.time < 280) {
      lastTapRef.current = null;
      if (relX < 0.35) { skip(-skipInterval); return; }
      if (relX > 0.65) { skip(skipInterval); return; }
      toggleFullscreen();
      return;
    }

    lastTapRef.current = { time: now, x: relX };
    if (openMenu !== null) { setOpenMenu(null); return; }
    if (showShortcuts) { setShowShortcuts(false); return; }
    const isTouch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
    if (isTouch && !controlsVisible && videoRef.current && !videoRef.current.paused) {
      scheduleHide();
      return;
    }
    togglePlay();
  }, [locked, skip, skipInterval, toggleFullscreen, togglePlay, openMenu, setOpenMenu, showShortcuts, controlsVisible, scheduleHide, videoRef]);

  const clearBufferTimer = (): void => {
    if (bufferTimerRef.current !== null) {
      clearTimeout(bufferTimerRef.current);
      bufferTimerRef.current = null;
    }
  };

  const videoHandlers = {
    onPlay: () => { clearBufferTimer(); setPlaying(true); setEnded(false); setBuffering(false); },
    onPlaying: () => { clearBufferTimer(); setPlaying(true); setBuffering(false); },
    onPause: () => { clearBufferTimer(); setPlaying(false); setBuffering(false); setControlsVisible(true); },
    onEnded: () => { clearBufferTimer(); setPlaying(false); setEnded(true); setBuffering(false); setControlsVisible(true); },
    onWaiting: () => {
      clearBufferTimer();
      bufferTimerRef.current = setTimeout(() => setBuffering(true), 280);
    },
    onCanPlay: () => { clearBufferTimer(); setBuffering(false); },
    onSeeked: () => { clearBufferTimer(); setBuffering(false); },
    onTimeUpdate: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      setCurrentTime(v.currentTime);
      if (v.buffered.length > 0) setBufferedEnd(v.buffered.end(v.buffered.length - 1));
      const now = Date.now();
      if (now - lastSavedAtRef.current >= 5000) {
        lastSavedAtRef.current = now;
        writeResume(mediaKey, v.currentTime, v.duration);
      }
    },
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      if (Number.isFinite(v.duration)) setDuration(v.duration);

      const prefs = readPrefs();
      if (typeof prefs.volume === "number") { v.volume = prefs.volume; setVolume(prefs.volume); }
      if (typeof prefs.muted === "boolean") { v.muted = prefs.muted; setMuted(prefs.muted); }
      const rate = typeof prefs.playbackRate === "number" ? prefs.playbackRate : playbackRate;
      v.playbackRate = rate;
      setPlaybackRate(rate);

      if (!resumedRef.current) {
        resumedRef.current = true;
        const saved = readResume(mediaKey);
        if (saved > 10 && (!Number.isFinite(v.duration) || saved < v.duration - 15)) {
          v.currentTime = saved;
          setCurrentTime(saved);
          flashSeek(`Resumed ${formatTime(saved)}`);
        }
      }
    },
    onDurationChange: (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      if (Number.isFinite(v.duration)) setDuration(v.duration);
    },
  };

  const markResumed = useCallback((): void => {
    resumedRef.current = true;
  }, []);

  return {
    playing, ended, setEnded, buffering, setBuffering, fatalError, setFatalError,
    currentTime, duration, bufferedEnd, volume, muted, playbackRate, fullscreen,
    controlsVisible, openMenu, setOpenMenu, showRemaining, toggleRemaining: () => setShowRemaining((r) => !r),
    showShortcuts, setShowShortcuts, seekFeedback, flashSeek, retryKey, markResumed,
    scheduleHide, hideControls, togglePlay, skip, seekTo, toggleMute, changeVolume, selectSpeed,
    toggleFullscreen, togglePiP, retry, handleVideoTap, videoHandlers,
    locked, toggleLock, skipInterval, setSkipInterval, aspectMode, setAspectMode,
  };
}
