"use client";
import { useState } from "react";
import type { Media } from "@/lib/catalog";
import type { Season, Trailer } from "@/lib/tmdb";
import { WatchlistButton } from "@/components/watchlist-button";
import { WatchButton } from "@/components/player/components/watch-button";
import { TrailerButton } from "@/components/player/components/trailer-button";

type TvEpisodePlayProps = {
  id: number;
  title: string;
  seasons: Season[];
  trailerKey: string | null;
  trailers?: Trailer[];
  media: Media;
};

export function TvEpisodePlay({ id, title, seasons, trailerKey, trailers, media }: TvEpisodePlayProps) {
  const regular = seasons.filter((s) => s.number > 0);
  const availableSeasons = regular.length > 0 ? regular : seasons.length > 0 ? seasons : [{ id: 1, name: "Season 1", number: 1, episodes: 1, date: "", posterPath: null }];
  const [season, setSeason] = useState(availableSeasons[0].number);
  const [episode, setEpisode] = useState(1);
  const activeSeason = availableSeasons.find((s) => s.number === season) ?? availableSeasons[0];
  const episodeCount = Math.max(activeSeason.episodes, 1);
  const safeEpisode = Math.min(episode, episodeCount);

  const selectClass = "rounded-full bg-white/12 px-3.5 py-2 text-sm font-medium text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white";

  return (
    <div className="mt-6 space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="sr-only" htmlFor="tv-season-select">Season</label>
        <select id="tv-season-select" value={activeSeason.number} onChange={(e) => { setSeason(Number(e.target.value)); setEpisode(1); }} className={selectClass}>
          {availableSeasons.map((s) => (<option key={s.id} value={s.number} className="bg-night text-white">{s.name || `Season ${s.number}`}</option>))}
        </select>
        <label className="sr-only" htmlFor="tv-episode-select">Episode</label>
        <select id="tv-episode-select" value={safeEpisode} onChange={(e) => setEpisode(Number(e.target.value))} className={selectClass}>
          {Array.from({ length: episodeCount }, (_, i) => i + 1).map((ep) => (<option key={ep} value={ep} className="bg-night text-white">Episode {ep}</option>))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3 phone:flex-col phone:items-stretch phone:*:justify-center">
        <WatchButton type="tv" id={id} season={activeSeason.number} episode={safeEpisode} label={`Play S${activeSeason.number} · E${safeEpisode}`} />
        {trailerKey && <TrailerButton videoKey={trailerKey} trailers={trailers} title={title} variant="glass" />}
        <WatchlistButton item={media} />
      </div>
    </div>
  );
}
