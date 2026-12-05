"use client";
import type { Stream } from "@/lib/streams";
import { languageLabel } from "@/lib/media-language";
import { MoviePlayerStatus } from "@/components/player/components/movie-player-status";
import { useState } from "react";
import { MoviePlayerHeader } from "@/components/player/components/movie-player-controls";

export type StreamPlayerProps = {
  title: string;
  streams: Stream[];
  progressKey: string;
  poster?: string | null;
  source?: string;
  autoPlay?: boolean;
  providers?: { id: string; label: string }[];
  selectedProviderId?: string | null;
};

const langLabel = (code: string) => (code === "und" ? "Default audio" : languageLabel(code));

export function StreamPlayer({ title, streams, poster, source }: StreamPlayerProps) {
  const [playing, setPlaying] = useState(false);
  const stream = streams[0];

  return (
    <div
      role="region"
      aria-label={`${title} player`}
      className="group relative aspect-video w-full overflow-hidden rounded-2xl bg-night text-white shadow-card ring-1 ring-white/15 outline-none focus-visible:ring-2 focus-visible:ring-accent sm:rounded-[28px]"
    >
      {stream ? (
        <video
          poster={poster ?? undefined}
          playsInline
          preload="metadata"
          controls
          className="size-full bg-black object-contain"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      ) : (
        <div className="grid size-full place-items-center text-white/70">No stream available</div>
      )}

      <MoviePlayerHeader
        title={title}
        sourceDescription={stream ? `${langLabel(stream.language)} · ${stream.quality}${source ? ` · ${source}` : ""}` : ""}
        menus={[]}
        visible={!playing}
      />
      <MoviePlayerStatus failed={!stream} buffering={false} playing={playing} hasStarted={playing} title={title} onPlay={() => setPlaying(true)} onRetry={() => setPlaying(false)} />
    </div>
  );
}
