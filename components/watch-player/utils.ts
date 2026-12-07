export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4] as const;
export const SKIP_INTERVALS = [5, 10, 15, 30] as const;
export const ASPECT_MODES = ["contain", "fill", "cover", "zoom"] as const;
export type AspectMode = (typeof ASPECT_MODES)[number];
export const ASPECT_LABELS: Record<AspectMode, string> = {
  contain: "Fit",
  fill: "Fill",
  cover: "Crop",
  zoom: "Zoom",
};

const PREFS_KEY = "reelio:player-prefs";

export type PlayerPrefs = {
  volume?: number;
  muted?: boolean;
  playbackRate?: number;
  audioLang?: string;
  subtitleLang?: string;
  skipInterval?: number;
  aspectMode?: AspectMode;
};

export function readPrefs(): PlayerPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? (JSON.parse(raw) as PlayerPrefs) : {};
  } catch {
    return {};
  }
}

export function writePrefs(patch: PlayerPrefs): void {
  try {
    const next = { ...readPrefs(), ...patch };
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch { }
}

export function readResume(mediaKey?: string): number {
  if (!mediaKey) return 0;
  try {
    const val = Number(localStorage.getItem(`reelio:resume:${mediaKey}`));
    return Number.isFinite(val) && val > 10 ? val : 0;
  } catch {
    return 0;
  }
}

export function writeResume(mediaKey: string | undefined, time: number, duration: number): void {
  if (!mediaKey || !Number.isFinite(duration) || duration < 60) return;
  try {
    const key = `reelio:resume:${mediaKey}`;
    if (time > 10 && time < duration - 15) {
      localStorage.setItem(key, String(Math.floor(time)));
    } else if (time >= duration - 15) {
      localStorage.removeItem(key);
    }
  } catch { }
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export const SHEET_CLASS = "fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[70dvh] w-auto max-w-sm -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-neutral-900/95 p-3.5 shadow-2xl backdrop-blur-xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:bottom-full sm:z-40 sm:mx-0 sm:mb-2 sm:max-h-[min(70dvh,22rem)] sm:w-56 sm:max-w-none sm:translate-y-0 sm:rounded-xl sm:p-2 short:max-h-[calc(100dvh-4.5rem)]";
