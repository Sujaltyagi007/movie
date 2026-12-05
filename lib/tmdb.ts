import { LISTS, type ListKey, type Media, type MediaType } from "@/lib/catalog";

export { imageUrl, releaseYear } from "@/lib/catalog";
export type { Media, MediaType } from "@/lib/catalog";

export const REGION = process.env.TMDB_REGION || "US";

const API_BASE = process.env.TMDB_API_BASE?.trim() || "";
const READ_ACCESS = process.env.TMDB_READ_ACCESS;
const API_KEY = process.env.TMDB_API_KEY;

async function tmdb<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
  const url = new URL(API_BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  if (!READ_ACCESS && API_KEY) url.searchParams.set("api_key", API_KEY);

  const headers: Record<string, string> = { Accept: "application/json" };
  if (READ_ACCESS) headers.Authorization = `Bearer ${READ_ACCESS}`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers, next: { revalidate: 3600 } });
      if (!res.ok) throw new Error(`TMDB ${path} failed: ${res.status}`);
      return (await res.json()) as T;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`TMDB ${path} failed`);
}

type RawProvider = { provider_id: number; provider_name: string; logo_path: string | null; display_priorities?: Record<string, number> };

type RawMedia = {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  vote_average?: number;
  release_date?: string;
  first_air_date?: string;
  genre_ids?: number[];
  poster_path: string | null;
  backdrop_path: string | null;
  media_type?: string;
};

function toMedia(raw: RawMedia, fallbackType: MediaType): Media {
  const mediaType: MediaType = raw.media_type === "movie" || raw.media_type === "tv" ? raw.media_type : fallbackType;
  return {
    id: raw.id,
    mediaType,
    title: raw.title ?? raw.name ?? "",
    overview: raw.overview ?? "",
    rating: raw.vote_average ?? 0,
    date: raw.release_date ?? raw.first_air_date ?? "",
    genreIds: raw.genre_ids ?? [],
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
  };
}

export type MediaPage = { items: Media[]; page: number; totalPages: number };

export async function getTrending(type: "all" | MediaType, window: "day" | "week"): Promise<Media[]> {
  const data = await tmdb<{ results: RawMedia[] }>(`/trending/${type}/${window}`);
  return data.results.filter((r) => r.media_type !== "person").map((r) => toMedia(r, type === "all" ? "movie" : type));
}

export async function getList<T extends MediaType>(type: T, list: ListKey<T>, page = 1): Promise<MediaPage> {
  const path = (LISTS[type] as Record<string, { path: string }>)[list as string].path;
  const data = await tmdb<{ results: RawMedia[]; page: number; total_pages: number }>(path, { page, region: REGION });
  return { items: data.results.map((r) => toMedia(r, type)), page: data.page, totalPages: data.total_pages };
}

export const PLACEHOLDER_ID = "__placeholder__";

export async function getPrerenderIds(type: MediaType, limit: number): Promise<{ id: string }[]> {
  try {
    const [trending, popular] = await Promise.all([getTrending(type, "week"), getList(type, "popular" as ListKey<MediaType>, 1)]);
    const ids = [...trending.map((m) => m.id), ...popular.items.map((m) => m.id)];
    const unique = [...new Set(ids)].slice(0, limit);
    return unique.length ? unique.map((id) => ({ id: String(id) })) : [{ id: PLACEHOLDER_ID }];
  } catch {
    return [{ id: PLACEHOLDER_ID }];
  }
}

export async function discover(type: MediaType, filters: { genre?: number; provider?: number; page?: number }): Promise<MediaPage> {
  const data = await tmdb<{ results: RawMedia[]; page: number; total_pages: number }>(`/discover/${type}`, {
    page: filters.page ?? 1,
    with_genres: filters.genre,
    with_watch_providers: filters.provider,
    watch_region: filters.provider ? REGION : undefined,
    sort_by: "popularity.desc",
  });
  return { items: data.results.map((r) => toMedia(r, type)), page: data.page, totalPages: data.total_pages };
}

const ANIME_GENRE_ID = 16;

export async function discoverAnime(page = 1): Promise<MediaPage> {
  const data = await tmdb<{ results: RawMedia[]; page: number; total_pages: number }>("/discover/tv", {
    page,
    with_genres: ANIME_GENRE_ID,
    with_origin_country: "JP",
    sort_by: "popularity.desc",
  });
  return { items: data.results.map((r) => toMedia(r, "tv")), page: data.page, totalPages: data.total_pages };
}

export async function searchMulti(query: string, page = 1): Promise<MediaPage> {
  if (!query.trim()) return { items: [], page: 1, totalPages: 1 };
  const data = await tmdb<{ results: RawMedia[]; page: number; total_pages: number }>("/search/multi", { query, page, include_adult: false });
  const items = data.results.filter((r) => r.media_type === "movie" || r.media_type === "tv").map((r) => toMedia(r, r.media_type as MediaType));
  return { items, page: data.page, totalPages: data.total_pages };
}

export type Genre = { id: number; name: string };

export async function getGenres(type: MediaType): Promise<Genre[]> {
  const data = await tmdb<{ genres: Genre[] }>(`/genre/${type}/list`);
  return data.genres;
}

export async function getGenreNames(): Promise<Record<number, string>> {
  const [movie, tv] = await Promise.all([getGenres("movie"), getGenres("tv")]);
  const map: Record<number, string> = {};
  for (const g of [...movie, ...tv]) map[g.id] = g.name;
  return map;
}

export type Provider = { id: number; name: string; logoPath: string | null };

export async function getProviders(type: MediaType, limit = 12): Promise<Provider[]> {
  const data = await tmdb<{ results: RawProvider[] }>(`/watch/providers/${type}`, { watch_region: REGION });
  const sorted = [...data.results].sort((a, b) => (a.display_priorities?.[REGION] ?? 999) - (b.display_priorities?.[REGION] ?? 999));
  return sorted.slice(0, limit).map((p) => ({ id: p.provider_id, name: serviceName(p.provider_name), logoPath: p.logo_path }));
}

export function serviceName(name: string) {
  return name.replace(/\s+((standard|basic|premium|essential)\s+)?with ads$/i, "").replace(/\s+(free|premium|essential|basic|standard)$/i, "").trim();
}

type RawWatchRegion = { link?: string; flatrate?: RawProvider[]; rent?: RawProvider[]; buy?: RawProvider[] };

async function getWatchOptions(type: MediaType, id: number | string): Promise<WatchOptions | null> {
  try {
    const data = await tmdb<{ results: Record<string, RawWatchRegion> }>(`/${type}/${id}/watch/providers`);
    const region = data.results[REGION];
    if (!region) return null;
    const map = (list?: RawProvider[]) => (list ?? []).map((p) => ({ id: p.provider_id, name: serviceName(p.provider_name), logoPath: p.logo_path }));
    return { link: region.link ?? null, stream: map(region.flatrate), rent: map(region.rent), buy: map(region.buy) };
  } catch {
    return null;
  }
}

export async function getStreamingProviders(type: MediaType, id: number): Promise<Provider[]> {
  const watch = await getWatchOptions(type, id);
  return watch?.stream ?? [];
}

export async function getTopProviders(limit = 10): Promise<Provider[]> {
  return getProviders("movie", limit);
}

type Video = { key: string; site: string; type: string; official: boolean; iso_639_1?: string; name?: string };

export function pickTrailer(videos: Video[]): Video | undefined {
  const youtube = videos.filter((v) => v.site === "YouTube");
  return youtube.find((v) => v.type === "Trailer" && v.official) ?? youtube.find((v) => v.type === "Trailer") ?? youtube[0];
}

export type Trailer = { key: string; language: string; name: string };

export function pickTrailers(videos: Video[], originalLanguage = ""): Trailer[] {
  const youtube = videos.filter((v) => v.site === "YouTube" && v.type === "Trailer");
  const byLanguage = new Map<string, Video>();
  for (const v of youtube) {
    const lang = v.iso_639_1 || "en";
    const existing = byLanguage.get(lang);
    if (!existing || (v.official && !existing.official)) byLanguage.set(lang, v);
  }
  return [...byLanguage.values()]
    .sort((a, b) => Number(b.iso_639_1 === originalLanguage) - Number(a.iso_639_1 === originalLanguage))
    .map((v) => ({ key: v.key, language: v.iso_639_1 || "en", name: v.name || "Trailer" }));
}

export type CastMember = { id: number; name: string; character: string; profile_path: string | null };

export type WatchOptions = { link: string | null; stream: Provider[]; rent: Provider[]; buy: Provider[] };

export type SpokenLanguage = { code: string; name: string };

export type Details = {
  id: number;
  mediaType: MediaType;
  title: string;
  overview: string;
  tagline: string;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number;
  voteCount: number;
  certification: string;
  date: string;
  genres: Genre[];
  cast: CastMember[];
  trailerKey: string | null;
  trailers: Trailer[];
  originalLanguage: string;
  spokenLanguages: SpokenLanguage[];
  imdbId?: string | null;
  related: Media[];
  watch: WatchOptions | null;
};

export type MovieDetails = Details & { mediaType: "movie"; runtime: number | null; imdbId: string | null };

type RawCast = { id: number; name: string; character: string; profile_path: string | null };
type RawSpokenLanguage = { iso_639_1: string; name: string; english_name?: string };

type RawMovieDetails = {
  id: number;
  title: string;
  overview: string;
  tagline: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  vote_count: number;
  release_date: string | null;
  runtime: number | null;
  genres: Genre[];
  original_language: string;
  spoken_languages?: RawSpokenLanguage[];
  imdb_id?: string | null;
  credits?: { cast: RawCast[] };
  videos?: { results: Video[] };
  external_ids?: { imdb_id?: string | null };
  recommendations?: { results: RawMedia[] };
  release_dates?: { results: { iso_3166_1: string; release_dates: { certification: string }[] }[] };
};

export async function getMovie(id: string): Promise<MovieDetails | null> {
  if (id === PLACEHOLDER_ID) return null;
  try {
    const [d, watch] = await Promise.all([
      tmdb<RawMovieDetails>(`/movie/${id}`, { append_to_response: "credits,videos,external_ids,recommendations,release_dates" }),
      getWatchOptions("movie", id),
    ]);
    const trailers = pickTrailers(d.videos?.results ?? [], d.original_language);
    const trailer = pickTrailer(d.videos?.results ?? []);
    const certification = d.release_dates?.results.find((r) => r.iso_3166_1 === REGION)?.release_dates.find((rd) => rd.certification)?.certification ?? "";
    return {
      id: d.id,
      mediaType: "movie",
      title: d.title,
      overview: d.overview ?? "",
      tagline: d.tagline ?? "",
      posterPath: d.poster_path,
      backdropPath: d.backdrop_path,
      rating: d.vote_average ?? 0,
      voteCount: d.vote_count ?? 0,
      certification,
      date: d.release_date ?? "",
      genres: d.genres ?? [],
      cast: (d.credits?.cast ?? []).slice(0, 20).map((c) => ({ id: c.id, name: c.name, character: c.character, profile_path: c.profile_path })),
      trailerKey: trailer?.key ?? null,
      trailers,
      originalLanguage: d.original_language ?? "",
      spokenLanguages: (d.spoken_languages ?? []).map((l) => ({ code: l.iso_639_1, name: l.english_name ?? l.name })),
      imdbId: d.external_ids?.imdb_id ?? d.imdb_id ?? null,
      related: (d.recommendations?.results ?? []).slice(0, 12).map((r) => toMedia(r, "movie")),
      watch,
      runtime: d.runtime ?? null,
    };
  } catch {
    return null;
  }
}

export type Season = { id: number; name: string; number: number; episodes: number; date: string; posterPath: string | null };

export type TvDetails = Details & {
  mediaType: "tv";
  imdbId: string | null;
  status: string;
  lastAirDate: string;
  seasonCount: number;
  episodeCount: number;
  episodeRuntime: number | null;
  networks: Provider[];
  creators: string[];
  seasons: Season[];
};

type RawTvDetails = {
  id: number;
  name: string;
  overview: string;
  tagline: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  vote_count: number;
  first_air_date: string | null;
  last_air_date: string | null;
  status: string;
  number_of_seasons: number;
  number_of_episodes: number;
  episode_run_time?: number[];
  genres: Genre[];
  original_language: string;
  spoken_languages?: RawSpokenLanguage[];
  networks?: { id: number; name: string; logo_path: string | null }[];
  created_by?: { name: string }[];
  seasons?: { id: number; name: string; season_number: number; episode_count: number; air_date: string | null; poster_path: string | null }[];
  credits?: { cast: RawCast[] };
  videos?: { results: Video[] };
  external_ids?: { imdb_id?: string | null };
  recommendations?: { results: RawMedia[] };
};

export async function getTv(id: string): Promise<TvDetails | null> {
  if (id === PLACEHOLDER_ID) return null;
  try {
    const [d, watch] = await Promise.all([
      tmdb<RawTvDetails>(`/tv/${id}`, { append_to_response: "credits,videos,external_ids,recommendations" }),
      getWatchOptions("tv", id),
    ]);
    const trailers = pickTrailers(d.videos?.results ?? [], d.original_language);
    const trailer = pickTrailer(d.videos?.results ?? []);
    return {
      id: d.id,
      mediaType: "tv",
      title: d.name,
      overview: d.overview ?? "",
      tagline: d.tagline ?? "",
      posterPath: d.poster_path,
      backdropPath: d.backdrop_path,
      rating: d.vote_average ?? 0,
      voteCount: d.vote_count ?? 0,
      certification: "",
      date: d.first_air_date ?? "",
      genres: d.genres ?? [],
      cast: (d.credits?.cast ?? []).slice(0, 20).map((c) => ({ id: c.id, name: c.name, character: c.character, profile_path: c.profile_path })),
      trailerKey: trailer?.key ?? null,
      trailers,
      originalLanguage: d.original_language ?? "",
      spokenLanguages: (d.spoken_languages ?? []).map((l) => ({ code: l.iso_639_1, name: l.english_name ?? l.name })),
      imdbId: d.external_ids?.imdb_id ?? null,
      related: (d.recommendations?.results ?? []).slice(0, 12).map((r) => toMedia(r, "tv")),
      watch,
      status: d.status ?? "",
      lastAirDate: d.last_air_date ?? "",
      seasonCount: d.number_of_seasons ?? 0,
      episodeCount: d.number_of_episodes ?? 0,
      episodeRuntime: d.episode_run_time?.[0] ?? null,
      networks: (d.networks ?? []).map((n) => ({ id: n.id, name: n.name, logoPath: n.logo_path })),
      creators: (d.created_by ?? []).map((c) => c.name),
      seasons: (d.seasons ?? []).map((s) => ({ id: s.id, name: s.name, number: s.season_number, episodes: s.episode_count, date: s.air_date ?? "", posterPath: s.poster_path })),
    };
  } catch {
    return null;
  }
}

export type BannerExtras = {
  runtime: number | null;
  genres: string[];
  trailerKey: string | null;
  logo: { path: string; width: number; height: number } | null;
};

type RawBannerDetails = {
  runtime?: number;
  episode_run_time?: number[];
  genres?: Genre[];
  videos?: { results: Video[] };
  images?: { logos: { file_path: string; width: number; height: number; iso_639_1: string | null }[] };
};

export async function getBannerExtras(type: MediaType, id: number): Promise<BannerExtras> {
  try {
    const d = await tmdb<RawBannerDetails>(`/${type}/${id}`, { append_to_response: "videos,images", include_image_language: "en,null" });
    const trailer = pickTrailer(d.videos?.results ?? []);
    const logos = d.images?.logos ?? [];
    const logo = logos.find((l) => l.iso_639_1 === "en") ?? logos[0];
    return {
      runtime: type === "movie" ? d.runtime ?? null : d.episode_run_time?.[0] ?? null,
      genres: (d.genres ?? []).map((g) => g.name),
      trailerKey: trailer?.key ?? null,
      logo: logo ? { path: logo.file_path, width: logo.width, height: logo.height } : null,
    };
  } catch {
    return { runtime: null, genres: [], trailerKey: null, logo: null };
  }
}

export type PersonDetails = {
  id: number;
  name: string;
  biography: string;
  profilePath: string | null;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  knownForDepartment: string;
  homepage: string | null;
  imdbId: string | null;
  knownFor: Media[];
};

type RawPerson = {
  id: number;
  name: string;
  biography?: string;
  profile_path: string | null;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  known_for_department?: string;
  homepage?: string | null;
  external_ids?: { imdb_id?: string | null };
  combined_credits?: { cast: (RawMedia & { popularity?: number })[] };
};

export async function getPerson(id: number): Promise<PersonDetails | null> {
  try {
    const p = await tmdb<RawPerson>(`/person/${id}`, { append_to_response: "external_ids,combined_credits" });
    const seen = new Set<string>();
    const knownFor = (p.combined_credits?.cast ?? [])
      .filter((c) => {
        if (!c.poster_path) return false;
        const key = `${c.media_type ?? "movie"}-${c.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
      .slice(0, 12)
      .map((c) => toMedia(c, c.media_type === "tv" ? "tv" : "movie"));

    return {
      id: p.id,
      name: p.name,
      biography: p.biography ?? "",
      profilePath: p.profile_path,
      birthday: p.birthday ?? null,
      deathday: p.deathday ?? null,
      placeOfBirth: p.place_of_birth ?? null,
      knownForDepartment: p.known_for_department ?? "",
      homepage: p.homepage ?? null,
      imdbId: p.external_ids?.imdb_id ?? null,
      knownFor,
    };
  } catch {
    return null;
  }
}
