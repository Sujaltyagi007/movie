import { NextRequest } from "next/server";
import type { StreamSource } from "@/lib/streams";
import { decryptSealedPayload } from "@/lib/media/decrypt";
import { resolveProviderManifests } from "@/lib/vidly-resolve";
import { buildProxyUrl, getMediaReferer } from "@/lib/hls-proxy";

export const maxDuration = 300;

type SealedPayload = {
  readonly streams?: readonly { readonly url?: string; readonly type?: string; readonly language?: string; readonly quality?: string }[];
};

function streamsFromPayload(decoded: unknown, providerId: string, referer: string, cookie?: string): StreamSource[] {
  if (!decoded || typeof decoded !== "object") return [];
  const payload = decoded as SealedPayload;
  const streams = payload.streams?.filter(
    (s): s is typeof s & { readonly url: string } =>
      typeof s.url === "string" && s.url.length > 0 && (s.type === "hls" || !s.type),
  );
  if (!streams || streams.length === 0) return [];
  return streams.map((s, i) => ({
    id: `${providerId}-${i}`,
    providerId,
    label: s.language ? `${providerId} · ${s.language}` : providerId,
    kind: "hls" as const,
    manifestUrl: buildProxyUrl(s.url, "m", referer, cookie ? { cookie } : undefined),
    resolvedAt: Date.now(),
  }));
}

export async function POST(req: NextRequest): Promise<Response> {
  const sp = req.nextUrl.searchParams;
  const provider = sp.get("provider")?.trim() ?? "";
  if (!/^[a-z0-9_-]{1,32}$/i.test(provider)) {
    return Response.json({ servers: [] }, { status: 400 });
  }

  const body = await req.text();
  const decoded = decryptSealedPayload(body);
  const servers = streamsFromPayload(decoded, provider, getMediaReferer());

  return Response.json({ servers }, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(req: NextRequest): Promise<Response> {
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "tv" ? "tv" : sp.get("kind") === "movie" ? "movie" : null;
  const id = sp.get("id")?.trim() ?? "";
  const provider = sp.get("provider")?.trim() ?? "";
  if (!kind || !/^\d+$/.test(id) || !/^[a-z0-9_-]{1,32}$/i.test(provider)) { return Response.json({ servers: [] }, { status: 400 }) }
  const season = kind === "tv" ? Number(sp.get("season")) || 1 : undefined;
  const episode = kind === "tv" ? Number(sp.get("episode")) || 1 : undefined;

  try {
    const resolved = await resolveProviderManifests(kind, id, provider, season, episode);
    const servers: StreamSource[] = resolved.filter((s) => s.url.length > 0).map((s) => ({
      id: s.id,
      providerId: s.providerId,
      label: s.label,
      kind: "hls" as const,
      manifestUrl: buildProxyUrl(s.url, "m", getMediaReferer(), s.cookie ? { cookie: s.cookie } : undefined),
      resolvedAt: s.resolvedAt,
    }));

    return Response.json({ servers }, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ servers: [] }, { status: 500 });
  }
}
