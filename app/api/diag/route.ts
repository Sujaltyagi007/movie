import { NextRequest } from "next/server";
import { probeEgress } from "@/lib/egress-fetch";
import { resolveManifests } from "@/lib/vidly-resolve";
import { decryptSealedPayload } from "@/lib/media/decrypt";
import { getMediaBaseUrl, fetchUpstreamText, rewriteHlsManifest } from "@/lib/hls-proxy";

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

  // --- egress probe ---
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
  const pageReferer = `${base}/${kind}/${id}`;

  // --- page fetch ---
  const pageUrl = `${base}/${kind === "tv" ? "tv" : "movie"}/${id}`;
  const pageStart = Date.now();
  let pageResult: { text: string; finalUrl: string; cookies?: string } | null = null;
  let pageFailure: string | undefined;
  try { pageResult = await fetchUpstreamText(pageUrl, pageReferer, budgetMs, req.signal) }
  catch (err) { pageFailure = err instanceof Error && err.name === "AbortError" ? "TIMEOUT" : "UPSTREAM_ERROR" }
  if (!pageResult) pageFailure ??= "UPSTREAM_ERROR";
  stages.push({
    stage: "page_fetch", ok: !!pageResult,
    durationMs: Date.now() - pageStart, failureMode: pageFailure,
    detail: pageResult ? { bytes: pageResult.text.length, hasCookies: !!pageResult.cookies } : undefined,
  });

  let token: string | null = null;
  let sealedPayload: unknown = null;
  let serverCount = 0;
  let streamCount = 0;
  let nextChunks: string[] = [];
  let buildId: string | null = null;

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

    // --- page structure analysis ---
    const hasNextData = pageResult.text.includes('__NEXT_DATA__');
    const buildIdMatch = pageResult.text.match(/buildId":"([^"]+)/);
    buildId = buildIdMatch?.[1] ?? null;
    nextChunks = [...pageResult.text.matchAll(/\/_next\/static\/chunks\/[^"]+\.js/g)].map(m => m[0]).slice(0, 15);
    const versionedBlobs = [...rsc.matchAll(/v\d+\.[A-Za-z0-9_-]{10,}/g)].map(m => m[0].slice(0, 40));
    const tRowMatch = rsc.match(/:T([0-9a-fA-F]+),(v\d+\.)/);
    const rscPreview = rsc.slice(0, 800);
    const rscLen = rsc.length;
    const apiUrls = [...pageResult.text.matchAll(/\/api\/[a-z0-9/_-]+/gi)].map(m => m[0]).slice(0, 10);
    const m3u8Urls = [...pageResult.text.matchAll(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/gi)].map(m => m[0]).slice(0, 5);
    const providers = [...rsc.matchAll(/"(?:provider|id)":"([a-z0-9_-]+)"/gi)].map(m => m[1]);

    stages.push({
      stage: "page_structure",
      ok: true,
      durationMs: 0,
      detail: {
        hasNextData, buildId,
        rscChunkCount: chunks.length, rscTotalLen: rscLen,
        tRowFound: !!tRowMatch, tRowVersion: tRowMatch?.[2] ?? null,
        versionedBlobs, apiUrls, m3u8Urls, providers,
        nextChunkCount: nextChunks.length,
        rscPreview,
      },
    });

    // --- sealed payload extraction (bug 2 fix: version-length-independent offset) ---
    let sealed: string | null = null;
    let sealedLen = 0;
    let expectedLen = 0;
    const tRow = /:T([0-9a-fA-F]+),(v\d+\.)/.exec(rsc);
    if (tRow) {
      expectedLen = parseInt(tRow[1], 16);
      const start = tRow.index + tRow[0].length - tRow[2].length;
      sealed = rsc.slice(start, start + expectedLen);
      sealedLen = sealed.length;
    } else {
      sealed = rsc.match(/"(v\d+\.[A-Za-z0-9_-]+)"/)?.[1] ?? null;
      sealedLen = sealed?.length ?? 0;
    }

    // bug 1 fix: guarded decrypt
    if (sealed) {
      try { sealedPayload = decryptSealedPayload(sealed); }
      catch (err) { sealedPayload = null; console.error("[DIAG] decrypt threw:", err instanceof Error ? err.message : err); }
    }
    const payload = sealedPayload as { servers?: unknown[]; streams?: unknown[] } | null;
    serverCount = Array.isArray(payload?.servers) ? payload.servers.length : 0;
    streamCount = Array.isArray(payload?.streams) ? payload.streams.length : 0;

    // bug 5 fix: split failure modes
    let decryptFailure: string | undefined;
    if (!token) decryptFailure = "NO_TOKEN";
    else if (!sealed) decryptFailure = "NO_SEALED";
    else if (!sealedPayload) decryptFailure = "DECRYPT_THREW";

    stages.push({
      stage: "rsc_decrypt",
      ok: !!token && !!sealedPayload,
      durationMs: Date.now() - parseStart,
      failureMode: decryptFailure,
      detail: { hasToken: !!token, servers: serverCount, initialStreams: streamCount, sealedLen, expectedLen, sealedPreview: sealed?.slice(0, 60) ?? null },
    });
  }

  // --- buildId data fetch (payload hunt) ---
  if (buildId && pageResult) {
    const dataUrl = `${base}/_next/data/${buildId}/${kind}/${id}.json`;
    const dataStart = Date.now();
    try {
      const r = await fetchUpstreamText(dataUrl, pageReferer, 15_000, req.signal, { skipCache: true });
      let keys: string[] = [];
      try { keys = Object.keys(JSON.parse(r?.text ?? "{}")?.props?.pageProps ?? {}); } catch {}
      stages.push({ stage: "next_data", ok: !!r, durationMs: Date.now() - dataStart,
        detail: { bytes: r?.text?.length ?? 0, keys, preview: r?.text?.slice(0, 300) ?? null } });
    } catch {
      stages.push({ stage: "next_data", ok: false, durationMs: Date.now() - dataStart, detail: {} });
    }
  }

  // --- chunk mining (payload hunt) ---
  if (nextChunks.length > 0) {
    const mineStart = Date.now();
    const chunkHits: string[] = [];
    for (const c of nextChunks.slice(0, 8)) {
      if (req.signal.aborted) break;
      try {
        const js = await fetchUpstreamText(new URL(c, base).href, pageReferer, 8_000, req.signal, { skipCache: true });
        if (!js) continue;
        const hits = js.text.match(/(?:sealed|v\d+\.[A-Za-z0-9_-]{8,}|x-token|\/api\/sources|decrypt|SEAL_KEY|cipher)[^,;{}"'\s]{0,30}/g)?.slice(0, 6);
        if (hits?.length) chunkHits.push(`${c.split("/").pop()}: ${hits.join(" | ")}`);
      } catch { /* skip */ }
    }
    stages.push({ stage: "chunk_mine", ok: chunkHits.length > 0, durationMs: Date.now() - mineStart, detail: { scanned: Math.min(nextChunks.length, 8), chunkHits } });
  }

  // --- api sources test (empty provider = initial load, like vidly client does) ---
  if (token) {
    const apiStart = Date.now();
    const qs = new URLSearchParams({ kind, provider: "", t: token, tmdb: id });
    const apiUrl = `${base}/api/sources?${qs.toString()}`;
    let apiDetail: Record<string, unknown> = {};
    try {
      // Try fetchUpstreamText first
      const apiRes = await fetchUpstreamText(apiUrl, pageReferer, 15_000, req.signal, { isApi: true, skipCache: true, cookie: pageResult?.cookies });
      if (apiRes) {
        const bodyPreview = apiRes.text.slice(0, 200);
        let decoded: unknown = null;
        try { decoded = decryptSealedPayload(apiRes.text); } catch {}
        const decodedStreams = decoded && typeof decoded === "object" ? (decoded as { streams?: unknown[] }).streams : null;
        apiDetail = { ok: true, bodyLen: apiRes.text.length, bodyPreview, decryptOk: !!decoded, streams: Array.isArray(decodedStreams) ? decodedStreams.length : 0 };
      } else {
        apiDetail = { ok: false, reason: "null_response" };
      }
    } catch (err) {
      apiDetail = { ok: false, reason: err instanceof Error ? err.message : "unknown" };
    }

    // Also try raw fetch as fallback diagnostic
    let rawDetail: Record<string, unknown> = {};
    try {
      const rawRes = await fetch(apiUrl, {
        headers: {
          "Referer": pageReferer,
          "Origin": new URL(pageReferer).origin,
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          "Accept": "application/json, text/plain, */*",
        },
        signal: AbortSignal.timeout(10_000),
      });
      const rawText = await rawRes.text();
      let rawDecoded: unknown = null;
      try { rawDecoded = decryptSealedPayload(rawText); } catch {}
      rawDetail = {
        status: rawRes.status,
        bodyLen: rawText.length,
        bodyPreview: rawText.slice(0, 100),
        decryptOk: !!rawDecoded,
        servers: rawDecoded && typeof rawDecoded === "object" ? (rawDecoded as { servers?: unknown[] }).servers?.length ?? 0 : 0,
      };
    } catch (err) {
      rawDetail = { error: err instanceof Error ? err.message : "unknown" };
    }

    stages.push({
      stage: "api_sources_direct",
      ok: Boolean(apiDetail.decryptOk),
      durationMs: Date.now() - apiStart,
      detail: { ...apiDetail, rawFetch: rawDetail },
    });
  }

  // --- resolve manifests ---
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
        id: s.id, providerId: s.providerId,
        label: s.label, hasUrl: s.url.length > 0,
      })),
    };
  } catch (err) {
    resolveResult = {
      ok: false,
      error: err instanceof Error ? err.message : "resolve failed",
    };
  }
  stages.push({
    stage: "resolve_manifests",
    ok: resolveResult.ok,
    durationMs: Date.now() - resolveStart,
    failureMode: !resolveResult.ok ? ("error" in resolveResult ? "UPSTREAM_ERROR" : "NO_MANIFEST") : undefined,
    detail: resolveResult as unknown as Record<string, unknown>,
  });

  // --- cdn manifest fetch ---
  if (firstManifestUrl) {
    const cdnStart = Date.now();
    try {
      const cdnRes = await fetchUpstreamText(firstManifestUrl, pageReferer, 10_000, req.signal, { isManifest: true, skipCache: true });
      const isValidM3u8 = cdnRes?.text?.includes("#EXTM3U") ?? false;
      const hasHevc = cdnRes?.text ? (cdnRes.text.includes("hev1.") || cdnRes.text.includes("hvc1.")) : false;
      const hasAvc = cdnRes?.text?.includes("avc1.") ?? false;
      const streamInfCount = (cdnRes?.text?.match(/#EXT-X-STREAM-INF/g) ?? []).length;
      const rewritten = cdnRes?.text ? rewriteHlsManifest(cdnRes.text, cdnRes.finalUrl, pageReferer) : null;
      const rewrittenPreview = rewritten?.slice(0, 500) ?? "null";
      const rewrittenValid = rewritten?.includes("#EXTM3U") ?? false;
      const proxyUrlCount = (rewritten?.match(/\/api\/hls\//g) ?? []).length;
      stages.push({
        stage: "cdn_manifest_fetch", ok: !!cdnRes && isValidM3u8,
        durationMs: Date.now() - cdnStart, detail: {
          url: firstManifestUrl.slice(0, 80) + "...",
          host: new URL(firstManifestUrl).hostname,
          fetched: !!cdnRes, bodyLen: cdnRes?.text?.length ?? 0,
          isValidM3u8, streamInfCount, hasHevc,
          hasAvc, hevcOnly: hasHevc && !hasAvc,
          rewrittenValid, proxyUrlCount, rewrittenPreview,
        },
      });
    } catch (err) {
      stages.push({
        stage: "cdn_manifest_fetch", ok: false,
        durationMs: Date.now() - cdnStart,
        detail: { error: err instanceof Error ? err.message : "unknown" },
      });
    }
  }

  const anyOk = stages.some(s => s.stage === "resolve_manifests" && s.ok);
  return Response.json({
    target: { kind, id },
    totalMs: Date.now() - overallStart,
    vercel: Boolean(process.env.VERCEL),
    budgetMs, stages,
  }, { status: anyOk ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
