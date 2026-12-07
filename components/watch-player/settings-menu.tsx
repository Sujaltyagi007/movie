import type { QualityOption } from "./types";
import type { StreamSource } from "@/lib/streams";
import { ASPECT_LABELS, ASPECT_MODES, SHEET_CLASS, SKIP_INTERVALS, SPEEDS, type AspectMode } from "./utils";
import { Check, Gauge, RectangleHorizontal, Server, Settings, SkipForward, X } from "lucide-react";

export function SettingsMenu({ playbackRate, qualityLevels, activeQualityId, activeQualityLabel, servers, activeServerId, skipInterval, aspectMode, open, onToggle, onSelectSpeed, onSelectQuality, onSelectServer, onClose, onSelectSkipInterval, onSelectAspectMode }: {
  playbackRate: number;
  qualityLevels: readonly QualityOption[];
  activeQualityId: number;
  activeQualityLabel: string;
  servers: readonly StreamSource[];
  activeServerId: string;
  skipInterval: number;
  aspectMode: AspectMode;
  open: boolean;
  onToggle: () => void;
  onSelectSpeed: (rate: number) => void;
  onSelectQuality: (id: number) => void;
  onSelectServer: (id: string) => void;
  onClose: () => void;
  onSelectSkipInterval: (seconds: number) => void;
  onSelectAspectMode: (mode: AspectMode) => void;
}) {
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={onToggle} aria-label="Playback settings" className={`flex h-8 items-center gap-1 rounded-lg px-1.5 text-xs font-medium hover:bg-white/15 sm:px-2 ${open ? "bg-white/15 text-amber-300" : ""}`}>
        <Settings className="size-4" />
        <span className="hidden md:inline">
          {playbackRate !== 1 ? `${playbackRate}x · ` : ""}
          {activeQualityLabel}
        </span>
      </button>
      {open && (
        <div className={SHEET_CLASS}>
          <div className="mb-2 flex items-center justify-between px-2 py-1 sm:hidden">
            <p className="text-[11px] font-semibold tracking-wider text-white/50 uppercase">Settings</p>
            <button type="button" onClick={onClose} aria-label="Close">
              <X className="size-4 text-white/60" />
            </button>
          </div>

          <div className="mb-2.5">
            <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold tracking-wider text-white/50 uppercase">
              <Gauge className="size-3.5" /> Playback Speed
            </p>
            <div className="grid grid-cols-5 gap-1.5 px-1">
              {SPEEDS.map((rate) => (
                <button key={rate} type="button" onClick={() => onSelectSpeed(rate)} className={`rounded-lg py-1.5 text-xs ${playbackRate === rate ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                  {rate}x
                </button>
              ))}
            </div>
          </div>

          <div className="mb-2.5">
            <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold tracking-wider text-white/50 uppercase">
              <SkipForward className="size-3.5" /> Skip Interval
            </p>
            <div className="grid grid-cols-4 gap-1.5 px-1">
              {SKIP_INTERVALS.map((s) => (
                <button key={s} type="button" onClick={() => onSelectSkipInterval(s)} className={`rounded-lg py-1.5 text-xs ${skipInterval === s ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                  {s}s
                </button>
              ))}
            </div>
          </div>

          <div className="mb-2.5">
            <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold tracking-wider text-white/50 uppercase">
              <RectangleHorizontal className="size-3.5" /> Aspect Ratio
            </p>
            <div className="grid grid-cols-4 gap-1.5 px-1">
              {ASPECT_MODES.map((mode) => (
                <button key={mode} type="button" onClick={() => onSelectAspectMode(mode)} className={`rounded-lg py-1.5 text-xs ${aspectMode === mode ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                  {ASPECT_LABELS[mode]}
                </button>
              ))}
            </div>
          </div>

          {servers.length > 1 && (
            <div className="mb-2.5">
              <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold tracking-wider text-white/50 uppercase">
                <Server className="size-3.5" /> Server
              </p>
              {servers.map((s) => (
                <button key={s.id} type="button" onClick={() => onSelectServer(s.id)} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs sm:py-1.5 ${activeServerId === s.id ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                  <span>{s.label}</span>
                  {activeServerId === s.id && <Check className="size-3.5" />}
                </button>
              ))}
            </div>
          )}

          {qualityLevels.length > 0 && (
            <div>
              <p className="px-2 py-1 text-[11px] font-semibold tracking-wider text-white/50 uppercase">Quality</p>
              <button type="button" onClick={() => onSelectQuality(-1)} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs sm:py-1.5 ${activeQualityId === -1 ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                <span>Auto</span>
                {activeQualityId === -1 && <Check className="size-3.5" />}
              </button>
              {qualityLevels.map((q) => (
                <button key={q.id} type="button" onClick={() => onSelectQuality(q.id)} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs sm:py-1.5 ${activeQualityId === q.id ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                  <span>{q.label}</span>
                  {activeQualityId === q.id && <Check className="size-3.5" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
