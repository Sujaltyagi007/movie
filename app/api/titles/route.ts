import { clampPage, getFeedPage, parseFeedQuery } from "@/lib/feed";
import { discoverAnime } from "@/lib/tmdb";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const page = clampPage(url.searchParams.get("page"));

  const tag = url.searchParams.get("tag");
  if (tag === "anime") return Response.json(await discoverAnime(page));

  const feed = parseFeedQuery(url.searchParams);
  if (!feed) return Response.json({ items: [], page: 1, totalPages: 1 });

  const result = await getFeedPage(feed, page);
  return Response.json(result);
}
