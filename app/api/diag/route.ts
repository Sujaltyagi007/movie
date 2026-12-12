import { NextRequest } from "next/server";
import { probeEgress } from "@/lib/egress-fetch";
import { resolveManifests } from "@/lib/vidly-resolve";
import { decryptSealedPayload } from "@/lib/media/decrypt";
import { getMediaBaseUrl, getMediaReferer, fetchUpstreamText, signHlsToken, rewriteHlsManifest } from "@/lib/hls-proxy";

export const maxDuration = 300;

type StageResult = {
  stage: string;
  ok: boolean;
  durationMs: number;
  failureMode?: string;
  detail?: Record<string, unknown>;
};

export async function GET(req: NextRequest): Promise<Response> {
  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "tv" ? "tv" : "movie";
  const id = sp.get("id")?.trim() || "1300968";
  const budgetMs = 45_000;
  const stages: StageResult[] = [];
  const overallStart = Date.now();
  const egressStart = Date.now();
  const egress = await probeEgress();
  stages.push({
    stage: "egress_probe",
    ok: egress.direct.ok || egress.jina.ok || egress.proxy.ok,
    durationMs: Date.now() - egressStart,
    detail: {
      direct: { ok: egress.direct.ok, status: egress.direct.status, ms: egress.direct.latencyMs },
      jina: { ok: egress.jina.ok, status: egress.jina.status, ms: egress.jina.latencyMs, configured: egress.jina.configured },
      proxy: { ok: egress.proxy.ok, status: egress.proxy.status, ms: egress.proxy.latencyMs, configured: egress.proxy.configured },
    },
  });

  const base = getMediaBaseUrl();
  const pageUrl = `${base}/${kind === "tv" ? "tv" : "movie"}/${id}`;
  const pageStart = Date.now();
  let pageResult: { text: string; finalUrl: string; cookies?: string } | null = null;
  let pageFailure: string | undefined;
  try {
    pageResult = await fetchUpstreamText(pageUrl, getMediaReferer(), budgetMs, req.signal);
  } catch (err) {
    pageFailure = err instanceof Error && err.name === "AbortError" ? "TIMEOUT" : "UPSTREAM_ERROR";
  }
  if (!pageResult) pageFailure ??= "UPSTREAM_ERROR";
  stages.push({
    stage: "page_fetch",
    ok: !!pageResult,
    durationMs: Date.now() - pageStart,
    failureMode: pageFailure,
    detail: pageResult ? { bytes: pageResult.text.length, hasCookies: !!pageResult.cookies } : undefined,
  });

  let token: string | null = null;
  let sealedPayload: unknown = null;
  let serverCount = 0;
  let streamCount = 0;
  if (pageResult) {
    const parseStart = Date.now();
    const pushRe = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
    const chunks: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = pushRe.exec(pageResult.text)) !== null) {
      try { chunks.push(JSON.parse(`"${m[1]}"`) as string); } catch { /* skip */ }
    }
    const rsc = chunks.join("");
    token = rsc.match(/"token":"([^"]+)"/)?.[1] ?? null;
    let sealed: string | null = null;
    const tRow = /:T([0-9a-fA-F]+),(v1\.)/.exec(rsc);
    if (tRow) {
      const byteLen = parseInt(tRow[1], 16);
      const start = tRow.index + tRow[0].length - 3;
      sealed = rsc.slice(start, start + byteLen);
    } else {
      sealed = rsc.match(/"(v1\.[A-Za-z0-9_-]+)"/)?.[1] ?? null;
    }
    if (sealed) sealedPayload = decryptSealedPayload(sealed);
    const payload = sealedPayload as { servers?: unknown[]; streams?: unknown[] } | null;
    serverCount = Array.isArray(payload?.servers) ? payload.servers.length : 0;
    streamCount = Array.isArray(payload?.streams) ? payload.streams.length : 0;
    stages.push({
      stage: "rsc_decrypt",
      ok: !!token && !!sealedPayload,
      durationMs: Date.now() - parseStart,
      failureMode: !token ? "DECRYPT_FAIL" : !sealedPayload ? "DECRYPT_FAIL" : undefined,
      detail: { hasToken: !!token, servers: serverCount, initialStreams: streamCount },
    });
  }

  if (token) {
    const apiStart = Date.now();
    const testProvider = "comet";
    const qs = new URLSearchParams({ kind, provider: testProvider, t: token, tmdb: id });
    const apiUrl = `${base}/api/sources?${qs.toString()}`;
    let apiDetail: Record<string, unknown> = {};
    try {
      const apiRes = await fetchUpstreamText(apiUrl, getMediaReferer(), 15_000, req.signal, { isApi: true, skipCache: true });
      if (apiRes) {
        const bodyPreview = apiRes.text.slice(0, 200);
        const decoded = decryptSealedPayload(apiRes.text);
        const decodedStreams = decoded && typeof decoded === "object" ? (decoded as { streams?: unknown[] }).streams : null;
        apiDetail = { ok: true, bodyLen: apiRes.text.length, bodyPreview, decryptOk: !!decoded, streams: Array.isArray(decodedStreams) ? decodedStreams.length : 0 };
      } else {
        apiDetail = { ok: false, reason: "null_response" };
      }
    } catch (err) {
      apiDetail = { ok: false, reason: err instanceof Error ? err.message : "unknown" };
    }
    stages.push({
      stage: "api_sources_jina",
      ok: Boolean(apiDetail.decryptOk),
      durationMs: Date.now() - apiStart,
      detail: apiDetail,
    });
  }

  const resolveStart = Date.now();
  let firstManifestUrl: string | null = null;
  let resolveResult: { ok: boolean; totalServers: number; playableCount: number; servers: { id: string; providerId: string; label: string; hasUrl: boolean }[] } | { ok: false; error: string };
  try {
    const servers = await resolveManifests(kind, id);
    const playable = servers.find((s) => s.url.length > 0);
    if (playable) firstManifestUrl = playable.url;
    resolveResult = {
      ok: servers.some((s) => s.url.length > 0),
      totalServers: servers.length,
      playableCount: servers.filter((s) => s.url.length > 0).length,
      servers: servers.map((s) => ({
        id: s.id,
        providerId: s.providerId,
        label: s.label,
        hasUrl: s.url.length > 0,
      })),
    };
  } catch (err) {
    resolveResult = {
      ok: false,
      error: err instanceof Error ? err.message : "resolve failed",
    };
  }
  const resolveMs = Date.now() - resolveStart;
  stages.push({
    stage: "resolve_manifests",
    ok: resolveResult.ok,
    durationMs: resolveMs,
    failureMode: !resolveResult.ok ? ("error" in resolveResult ? "UPSTREAM_ERROR" : "NO_MANIFEST") : undefined,
    detail: resolveResult as unknown as Record<string, unknown>,
  });

  if (firstManifestUrl) {
    const cdnStart = Date.now();
    try {
      const cdnRes = await fetchUpstreamText(firstManifestUrl, getMediaReferer(), 10_000, req.signal, { isManifest: true, skipCache: true });
      const isValidM3u8 = cdnRes?.text?.includes("#EXTM3U") ?? false;
      const hasHevc = cdnRes?.text ? (cdnRes.text.includes("hev1.") || cdnRes.text.includes("hvc1.")) : false;
      const hasAvc = cdnRes?.text?.includes("avc1.") ?? false;
      const streamInfCount = (cdnRes?.text?.match(/#EXT-X-STREAM-INF/g) ?? []).length;
      const referer = getMediaReferer();
      const rewritten = cdnRes?.text ? rewriteHlsManifest(cdnRes.text, cdnRes.finalUrl, referer) : null;
      const rewrittenPreview = rewritten?.slice(0, 500) ?? "null";
      const rewrittenValid = rewritten?.includes("#EXTM3U") ?? false;
      const proxyUrlCount = (rewritten?.match(/\/api\/hls\//g) ?? []).length;
      stages.push({
        stage: "cdn_manifest_fetch",
        ok: !!cdnRes && isValidM3u8,
        durationMs: Date.now() - cdnStart,
        detail: {
          url: firstManifestUrl.slice(0, 80) + "...",
          host: new URL(firstManifestUrl).hostname,
          fetched: !!cdnRes,
          bodyLen: cdnRes?.text?.length ?? 0,
          isValidM3u8,
          streamInfCount,
          hasHevc,
          hasAvc,
          hevcOnly: hasHevc && !hasAvc,
          rewrittenValid,
          proxyUrlCount,
          rewrittenPreview,
        },
      });
    } catch (err) {
      stages.push({
        stage: "cdn_manifest_fetch",
        ok: false,
        durationMs: Date.now() - cdnStart,
        detail: { error: err instanceof Error ? err.message : "unknown" },
      });
    }
  }

  return Response.json({
    target: { kind, id },
    totalMs: Date.now() - overallStart,
    vercel: Boolean(process.env.VERCEL),
    budgetMs,
    stages,
  }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
