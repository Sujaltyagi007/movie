export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

const PREFS_KEY = "reelio:player-prefs";

export type PlayerPrefs = {
  volume?: number;
  muted?: boolean;
  playbackRate?: number;
  audioLang?: string;
  subtitleLang?: string;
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

export const SHEET_CLASS = "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 max-h-[65vh] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-neutral-900/95 p-3 shadow-2xl backdrop-blur-xl sm:absolute sm:inset-x-auto sm:right-0 sm:bottom-full sm:mb-2 sm:w-56 sm:rounded-xl sm:p-2";
