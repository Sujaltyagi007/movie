import type { GestureFeedback } from "./types";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const TAP_MS = 280;
const LONG_PRESS_MS = 500;
const MOVE_THRESHOLD = 10;

type DragMode = "none" | "seek" | "volume" | "brightness" | "pinch";

export function useTouchGestures({ containerRef, locked, currentTime, duration, volume, playbackRate, skipInterval, changeVolume, skip, seekTo, togglePlay, selectSpeed }: {
  containerRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  locked: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  skipInterval: number;
  changeVolume: (v: number) => void;
  skip: (delta: number) => void;
  seekTo: (time: number) => void;
  togglePlay: () => void;
  selectSpeed: (rate: number) => void;
  scheduleHide: () => void;
  hideControls: () => void;
  controlsVisible: boolean;
}) {
  const [brightness, setBrightness] = useState(1);
  const [zoomScale, setZoomScale] = useState(1);
  const [feedback, setFeedback] = useState<GestureFeedback | null>(null);
  const [longPressActive, setLongPressActive] = useState(false);

  const modeRef = useRef<DragMode>("none");
  const startRef = useRef({ x: 0, y: 0, time: 0, volume: 1, brightness: 1, dist: 0, scale: 1 });
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevRateRef = useRef<number | null>(null);
  const seekTargetRef = useRef<number | null>(null);
  const movedRef = useRef(false);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const endLongPress = useCallback(() => {
    clearLongPress();
    if (prevRateRef.current !== null) {
      selectSpeed(prevRateRef.current);
      prevRateRef.current = null;
      setLongPressActive(false);
    }
  }, [clearLongPress, selectSpeed]);

  const flash = useCallback((f: GestureFeedback) => {
    setFeedback(f);
  }, []);

  const onTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (locked) return;
    movedRef.current = false;
    seekTargetRef.current = null;

    if (e.touches.length === 2) {
      modeRef.current = "pinch";
      const [a, b] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      startRef.current.dist = dist;
      startRef.current.scale = zoomScale;
      clearLongPress();
      return;
    }

    const t = e.touches[0];
    modeRef.current = "none";
    startRef.current.x = t.clientX;
    startRef.current.y = t.clientY;
    startRef.current.time = Date.now();
    startRef.current.volume = volume;
    startRef.current.brightness = brightness;

    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      if (movedRef.current) return;
      prevRateRef.current = playbackRate;
      selectSpeed(2);
      setLongPressActive(true);
      flash({ kind: "speed", value: 2 });
    }, LONG_PRESS_MS);
  }, [locked, zoomScale, volume, brightness, clearLongPress, playbackRate, selectSpeed, flash]);

  const onTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (locked) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (modeRef.current === "pinch" && e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const ratio = startRef.current.dist > 0 ? dist / startRef.current.dist : 1;
      setZoomScale(Math.min(3, Math.max(1, startRef.current.scale * ratio)));
      return;
    }

    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - startRef.current.x;
    const dy = t.clientY - startRef.current.y;

    if (modeRef.current === "none") {
      if (Math.abs(dx) < MOVE_THRESHOLD && Math.abs(dy) < MOVE_THRESHOLD) return;
      movedRef.current = true;
      endLongPress();
      modeRef.current = Math.abs(dx) > Math.abs(dy) ? "seek" : startRef.current.x - rect.left < rect.width / 2 ? "brightness" : "volume";
    }

    if (modeRef.current === "seek" && duration > 0) {
      const delta = (dx / rect.width) * Math.max(60, duration * 0.4);
      const target = Math.min(duration, Math.max(0, currentTime + delta));
      seekTargetRef.current = target;
      flash({ kind: "seek", delta, target });
    } else if (modeRef.current === "brightness") {
      const next = Math.min(1.6, Math.max(0.4, startRef.current.brightness - dy / rect.height));
      setBrightness(next);
      flash({ kind: "brightness", value: next });
    } else if (modeRef.current === "volume") {
      const next = Math.min(1, Math.max(0, startRef.current.volume - dy / rect.height));
      changeVolume(next);
      flash({ kind: "volume", value: next });
    }
  }, [locked, containerRef, duration, currentTime, changeVolume, endLongPress, flash]);

  const onTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (locked) return;
    if (e.cancelable) e.preventDefault();
    endLongPress();
    setFeedback(null);

    if (modeRef.current === "pinch") {
      modeRef.current = "none";
      if (zoomScale < 1.05) setZoomScale(1);
      return;
    }

    if (modeRef.current === "seek") {
      if (seekTargetRef.current !== null) seekTo(seekTargetRef.current);
      modeRef.current = "none";
      return;
    }
    if (modeRef.current === "brightness" || modeRef.current === "volume") {
      modeRef.current = "none";
      return;
    }

    const rect = containerRef.current?.getBoundingClientRect();
    const touch = e.changedTouches[0];
    if (!rect || !touch) return;
    const relX = (touch.clientX - rect.left) / Math.max(1, rect.width);
    const now = Date.now();
    const prev = lastTapRef.current;

    if (prev !== null && now - prev.time < TAP_MS) {
      lastTapRef.current = null;
      if (relX < 0.35) skip(-skipInterval);
      else if (relX > 0.65) skip(skipInterval);
      else togglePlay();
      return;
    }

    lastTapRef.current = { time: now, x: relX };
  }, [locked, endLongPress, containerRef, skip, skipInterval, togglePlay, zoomScale, seekTo]);

  useEffect(() => clearLongPress, [clearLongPress]);

  return {
    brightness,
    zoomScale,
    gestureFeedback: feedback,
    longPressActive,
    gestureHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}
