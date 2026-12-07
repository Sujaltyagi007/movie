import { NextRequest } from "next/server";
import { buildProxyUrl, getMediaReferer } from "@/lib/hls-proxy";
import type { StreamSource } from "@/lib/streams";
import { resolveProviderManifests } from "@/lib/vidly-resolve";

export const maxDuration = 30;

export async function GET(req: NextRequest): Promise<Response> {
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "tv" ? "tv" : sp.get("kind") === "movie" ? "movie" : null;
  const id = sp.get("id")?.trim() ?? "";
  const provider = sp.get("provider")?.trim() ?? "";

  if (!kind || !/^\d+$/.test(id) || !/^[a-z0-9_-]{1,32}$/i.test(provider)) {
    return Response.json({ servers: [] }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const season = kind === "tv" ? Number(sp.get("season")) || 1 : undefined;
  const episode = kind === "tv" ? Number(sp.get("episode")) || 1 : undefined;

  const resolved = await resolveProviderManifests(kind, id, provider, season, episode);
  const servers: StreamSource[] = resolved.filter((s) => s.url.length > 0).map((s) => ({
    id: s.id,
    providerId: s.providerId,
    label: s.label,
    kind: "hls",
    manifestUrl: buildProxyUrl(s.url, "m", getMediaReferer(), s.cookie ? { cookie: s.cookie } : undefined),
    resolvedAt: s.resolvedAt,
  }));

  return Response.json({ servers }, {
    status: servers.length > 0 ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}
