import { isListKey, mediaKey, type Media, type MediaType, type ProviderMap } from "@/lib/catalog";
import { discover, getList, getStreamingProviders, searchMulti, type MediaPage } from "@/lib/tmdb";
export type Feed = | { kind: "browse"; type: MediaType; list: string | null; genre: number | null; provider: number | null } | { kind: "search"; query: string; provider: number | null };
export const MAX_PAGE = 500;
const positiveInt = (value: string | null | undefined) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function clampPage(value: string | null | undefined) { return Math.min(positiveInt(value) ?? 1, MAX_PAGE) }

export function browseFeed(type: MediaType, params: { list?: string | null; genre?: string | null; provider?: string | null }): Feed {
  const genre = positiveInt(params.genre);
  const provider = positiveInt(params.provider);
  const list = genre || provider ? null : isListKey(type, params.list) ? params.list : "popular";
  return { kind: "browse", type, list, genre, provider };
}

export function searchFeed(query: string | null | undefined, provider?: string | null): Feed | null {
  const q = (query ?? "").trim().slice(0, 100);
  return q ? { kind: "search", query: q, provider: positiveInt(provider) } : null;
}

export function feedQuery(feed: Feed): string {
  const params = new URLSearchParams();
  if (feed.kind === "search") {
    params.set("q", feed.query);
    if (feed.provider) params.set("provider", String(feed.provider));
  } else {
    params.set("type", feed.type);
    if (feed.list) params.set("list", feed.list);
    if (feed.genre) params.set("genre", String(feed.genre));
    if (feed.provider) params.set("provider", String(feed.provider));
  }
  return params.toString();
}

export function parseFeedQuery(params: URLSearchParams): Feed | null {
  if (params.has("q")) return searchFeed(params.get("q"), params.get("provider"));
  const type = params.get("type");
  if (type !== "movie" && type !== "tv") return null;
  return browseFeed(type, { list: params.get("list"), genre: params.get("genre"), provider: params.get("provider") });
}

async function attachProviders(items: Media[]): Promise<ProviderMap> {
  const map: ProviderMap = {};
  await Promise.all(items.map(async (item) => {
    const providers = await getStreamingProviders(item.mediaType, item.id).catch(() => []);
    if (providers.length) map[mediaKey(item)] = providers;
  }));
  return map;
}

export type SearchFirstPage = { result: MediaPage; providers: Promise<ProviderMap> | null };

export async function getSearchFirstPage(feed: Extract<Feed, { kind: "search" }>, page: number): Promise<SearchFirstPage> {
  const result = await searchMulti(feed.query, page);
  if (feed.provider) {
    const providerMap = await attachProviders(result.items);
    const filtered = result.items.filter((item) => providerMap[mediaKey(item)]?.some((p) => p.id === feed.provider)).map((item) => ({ ...item, providers: providerMap[mediaKey(item)] }));
    return { result: { ...result, items: filtered }, providers: null };
  }
  return { result, providers: attachProviders(result.items) };
}

export async function getFeedPage(feed: Feed, page: number): Promise<MediaPage> {
  if (feed.kind === "search") return (await getSearchFirstPage(feed, page)).result;
  if (feed.list) return getList(feed.type, feed.list as never, page);
  return discover(feed.type, { genre: feed.genre ?? undefined, provider: feed.provider ?? undefined, page });
}
