import { NextRequest } from "next/server";
import type { StreamSource } from "@/lib/streams";
import { resolveProviderManifests } from "@/lib/vidly-resolve";
import { buildProxyUrl, getMediaReferer } from "@/lib/hls-proxy";

export const maxDuration = 300;

export async function GET(req: NextRequest): Promise<Response> {
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "tv" ? "tv" : sp.get("kind") === "movie" ? "movie" : null;
  const id = sp.get("id")?.trim() ?? "";
  const provider = sp.get("provider")?.trim() ?? "";

  if (!kind || !/^\d+$/.test(id) || !/^[a-z0-9_-]{1,32}$/i.test(provider)) {
    return Response.json(
      { servers: [], error: "invalid kind, id, or provider" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const season = kind === "tv" ? Number(sp.get("season")) || 1 : undefined;
  const episode = kind === "tv" ? Number(sp.get("episode")) || 1 : undefined;

  try {
    const resolved = await resolveProviderManifests(kind, id, provider, season, episode);
    const servers: StreamSource[] = resolved.filter((s) => s.url.length > 0).map((s) => ({
      id: s.id,
      providerId: s.providerId,
      label: s.label,
      kind: "hls",
      manifestUrl: buildProxyUrl(s.url, "m", getMediaReferer(), s.cookie ? { cookie: s.cookie } : undefined),
      resolvedAt: s.resolvedAt,
    }));

    if (servers.length === 0) {
      const error = `no streams resolved for provider "${provider}" (${kind}/${id})`;
      console.warn("[watch-source] empty result:", { kind, id, provider, season, episode, resolvedCount: resolved.length });
      return Response.json(
        { servers: [], error },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    return Response.json({ servers }, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const error = err instanceof Error ? err.message : "watch-source resolve failed";
    console.error("[watch-source] resolve error:", { kind, id, provider, season, episode, error });
    return Response.json(
      { servers: [], error },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
