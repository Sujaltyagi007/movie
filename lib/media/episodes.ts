export type AnimeAudioRoute = "sub" | "dub";

export type AnimeEpisode = {
  id?: string | number;
  number: number;
  title?: string;
};

export type AnimeEpisodesResponse = {
  episodes: AnimeEpisode[];
};

export async function getAnimeEpisodes(_animeId: string, _audio: AnimeAudioRoute): Promise<AnimeEpisodesResponse> {
  return { episodes: [] };
}
