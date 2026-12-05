import Link from "next/link";
import { formatTime } from "./utils";
import { TrackMenu } from "./track-menu";
import { ProgressBar } from "./progress-bar";
import { SettingsMenu } from "./settings-menu";
import type { AudioOption, EpisodeLink, MenuKey, QualityOption, SubtitleOption } from "./types";
import type { StreamSource } from "@/lib/streams";
import { AudioLines, Captions, Check, Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, RotateCw, Server, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import { SHEET_CLASS } from "./utils";

export function ControlBar({
  visible, playing, currentTime, duration, bufferedEnd, muted, volume, playbackRate, fullscreen,
  showRemaining, onToggleRemaining,
  audioTracks, activeAudioId, subtitleTracks, activeSubtitleId, qualityLevels, activeQualityId,
  servers, activeServerId, onSelectServer,
  prevEpisode, nextEpisode,
  openMenu, setOpenMenu,
  onTogglePlay, onSkip, onSeek, onToggleMute, onChangeVolume, onSelectAudio, onSelectSubtitle, onSelectSpeed, onSelectQuality,
  onTogglePiP, onToggleFullscreen,
}: {
  visible: boolean;
  playing: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  muted: boolean;
  volume: number;
  playbackRate: number;
  fullscreen: boolean;
  showRemaining: boolean;
  onToggleRemaining: () => void;
  audioTracks: readonly AudioOption[];
  activeAudioId: number;
  subtitleTracks: readonly SubtitleOption[];
  activeSubtitleId: number;
  qualityLevels: readonly QualityOption[];
  activeQualityId: number;
  servers: readonly StreamSource[];
  activeServerId: string;
  onSelectServer: (id: string) => void;
  prevEpisode?: EpisodeLink | null;
  nextEpisode?: EpisodeLink | null;
  openMenu: MenuKey | null;
  setOpenMenu: (menu: MenuKey | null) => void;
  onTogglePlay: () => void;
  onSkip: (delta: number) => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (value: number) => void;
  onSelectAudio: (id: number) => void;
  onSelectSubtitle: (id: number) => void;
  onSelectSpeed: (rate: number) => void;
  onSelectQuality: (id: number) => void;
  onTogglePiP: () => void;
  onToggleFullscreen: () => void;
}) {
  const activeQualityLabel = activeQualityId === -1 ? "Auto" : qualityLevels.find((q) => q.id === activeQualityId)?.label ?? "Auto";
  const activeAudioName = audioTracks.find((t) => t.id === activeAudioId)?.name ?? "Audio";
  const activeSubtitleName = activeSubtitleId >= 0 ? subtitleTracks.find((s) => s.id === activeSubtitleId)?.name ?? "CC" : "CC";
  const toggle = (menu: MenuKey) => setOpenMenu(openMenu === menu ? null : menu);
  const close = () => setOpenMenu(null);

  return (
    <div className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-3 pt-10 pb-2.5 transition-opacity duration-200 sm:px-4 sm:pb-3 ${visible ? "opacity-100" : "pointer-events-none opacity-0"}`}>
      <ProgressBar currentTime={currentTime} duration={duration} bufferedEnd={bufferedEnd} onSeek={(t) => { close(); onSeek(t); }} />

      <div className="flex items-center justify-between gap-1 text-xs sm:gap-2 sm:text-sm">
        <div className="flex items-center gap-0.5 sm:gap-1.5">
          {prevEpisode && (
            <Link href={prevEpisode.href} title={`Previous: ${prevEpisode.label}`} aria-label={`Previous episode ${prevEpisode.label}`} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:size-8">
              <SkipBack className="size-4" />
            </Link>
          )}
          <button type="button" onClick={onTogglePlay} aria-label={playing ? "Pause" : "Play"} className="hidden size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:flex sm:size-8">
            {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
          </button>
          {nextEpisode && (
            <Link href={nextEpisode.href} title={`Next: ${nextEpisode.label}`} aria-label={`Next episode ${nextEpisode.label}`} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:size-8">
              <SkipForward className="size-4" />
            </Link>
          )}
          <button type="button" onClick={() => onSkip(-10)} aria-label="Back 10 seconds" className="hidden size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:flex sm:size-8">
            <RotateCcw className="size-4" />
          </button>
          <button type="button" onClick={() => onSkip(10)} aria-label="Forward 10 seconds" className="hidden size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:flex sm:size-8">
            <RotateCw className="size-4" />
          </button>

          <div className="flex items-center gap-1">
            <button type="button" onClick={onToggleMute} aria-label={muted ? "Unmute" : "Mute"} className="flex size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:size-8">
              {muted || volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
            <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="Volume" onChange={(e) => onChangeVolume(Number(e.target.value))} className="hidden h-1 w-16 cursor-pointer accent-amber-400 sm:block" />
          </div>

          <button type="button" onClick={onToggleRemaining} title="Click to toggle remaining time" className="ml-1 font-mono text-[11px] text-white/85 hover:text-white sm:text-xs">
            {formatTime(currentTime)} <span className="text-white/50">/</span>{" "}
            {showRemaining && duration > 0 ? `-${formatTime(Math.max(0, duration - currentTime))}` : formatTime(duration)}
          </button>
        </div>

        <div className="relative flex items-center gap-0.5 sm:gap-1.5">
          {audioTracks.length > 0 && (
            <TrackMenu label="Audio Language" icon={AudioLines} summary={activeAudioName} items={audioTracks} activeId={activeAudioId}
              open={openMenu === "audio"} highlighted={false} onToggle={() => toggle("audio")} onSelect={(id) => { onSelectAudio(id); close(); }} onClose={close}
            />
          )}

          {subtitleTracks.length > 0 && (
            <TrackMenu label="Subtitles" icon={Captions} summary={activeSubtitleName} items={subtitleTracks} activeId={activeSubtitleId}
              offOption={{ id: -1, label: "Off" }} open={openMenu === "subs"} highlighted={activeSubtitleId >= 0}
              onToggle={() => toggle("subs")} onSelect={(id) => { onSelectSubtitle(id); close(); }} onClose={close}
            />
          )}

          {servers.length > 1 && (
            <div className="relative">
              <button type="button" onClick={() => toggle("server")} aria-label="Switch server" title="Switch server / language source" className={`flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium hover:bg-white/15 sm:h-8 ${openMenu === "server" ? "bg-white/15 text-amber-300" : ""}`}>
                <Server className="size-4" />
                <span className="hidden md:inline">{servers.find((s) => s.id === activeServerId)?.label ?? "Server"}</span>
              </button>
              {openMenu === "server" && (
                <div className={SHEET_CLASS}>
                  <div className="mb-1 flex items-center justify-between px-2 py-1">
                    <p className="text-[11px] font-semibold tracking-wider text-white/50 uppercase">Server &amp; Languages</p>
                    <button type="button" onClick={close} className="sm:hidden" aria-label="Close">
                      <X className="size-4 text-white/60" />
                    </button>
                  </div>
                  {servers.map((s) => (
                    <button key={s.id} type="button" onClick={() => { onSelectServer(s.id); close(); }} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs sm:py-1.5 ${s.id === activeServerId ? "bg-amber-400/20 font-semibold text-amber-300" : "hover:bg-white/10"}`}>
                      <span>{s.label}</span>
                      {s.id === activeServerId && <Check className="size-3.5" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <SettingsMenu
            playbackRate={playbackRate} qualityLevels={qualityLevels} activeQualityId={activeQualityId} activeQualityLabel={activeQualityLabel}
            servers={servers} activeServerId={activeServerId}
            open={openMenu === "settings"} onToggle={() => toggle("settings")}
            onSelectSpeed={(rate) => { onSelectSpeed(rate); close(); }} onSelectQuality={(id) => { onSelectQuality(id); close(); }}
            onSelectServer={(id) => { onSelectServer(id); close(); }} onClose={close}
          />

          <button type="button" onClick={onTogglePiP} aria-label="Picture in Picture" className="hidden size-8 items-center justify-center rounded-lg hover:bg-white/15 sm:inline-flex">
            <PictureInPicture2 className="size-4" />
          </button>
          <button type="button" onClick={onToggleFullscreen} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"} className="flex size-9 items-center justify-center rounded-lg hover:bg-white/15 sm:size-8">
            {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
