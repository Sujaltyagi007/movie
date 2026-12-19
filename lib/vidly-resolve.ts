import { io } from "next/cache";
import { detectCodecFromInitSegment, getHlsCodecProfile } from "./hls-manifest";
import { decryptSealedPayload } from "./media/decrypt";
import { fetchUpstreamText, getMediaBaseUrl, getMediaReferer } from "./hls-proxy";

const IMG_MEDIA_M3U8_RE = /https:\/\/img\.[a-z0-9.-]+\/media\/[^"'\\\s<>]+\.m3u8/i;
const GENERIC_M3U8_RE = /https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/i;
const TTL_MS = 45_000;
const SESSION_TTL_MS = 20_000;

function getFetchBudgetMs(): number {
  const env = process.env.FETCH_BUDGET_MS;
  if (env) { const n = Number(env); if (n > 0) return n; }
  return process.env.VERCEL ? 50_000 : 45_000;
}

type FailureMode = "TIMEOUT" | "UPSTREAM_ERROR" | "DECRYPT_FAIL" | "NO_MANIFEST";

function logFailure(mode: FailureMode, context: string, durationMs: number, extra?: Record<string, unknown>): void {
  console.error(`[vidly-resolve] ${mode} ${context} (${durationMs}ms)`, extra ?? "");
}

const HEVC_ONLY_PROVIDERS = new Set<string>();

const QUALITY_BONUS: Readonly<Record<string, number>> = {
  comet: 28, citadel: 24, flux: 22,
  ember: 20, singularity: 18, nimbus: 16,
  orbit: 15, zephyr: 10
};

const PROVIDER_TAG_FALLBACK: Readonly<Record<string, string>> = {
  zephyr: "4K", comet: "HD", nimbus: "HD", orbit: "HD",
  singularity: "HD",
  citadel: "Multi",
  flux: "Multi",
  ember: "Multi",
};

const EMBEDDED_AUDIO_PROVIDERS = new Set(["comet", "evion", "singularity"]);

export type ResolvedServer = {
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  readonly url: string;
  readonly cookie?: string;
  readonly resolvedAt: number;
};

type CandidateResult = {
  readonly providerId: string;
  readonly servers: readonly ResolvedServer[];
  readonly score: number;
  readonly hevcOnly: boolean;
};

type SealedStream = {
  readonly url?: string;
  readonly type?: string;
  readonly language?: string;
  readonly quality?: string;
};

type SealedServerMeta = {
  readonly id: string;
  readonly label?: string;
  readonly tag?: string;
};

type SealedPayload = {
  readonly provider?: { readonly id?: string; readonly label?: string };
  readonly servers?: readonly SealedServerMeta[];
  readonly streams?: readonly SealedStream[];
  readonly failed?: readonly { readonly id: string }[];
};

type PageSession = {
  readonly pageUrl: string;
  readonly token: string | null;
  readonly payload: SealedPayload | null;
  readonly cookies?: string;
  readonly html: string;
  readonly at: number;
};

const CACHE = new Map<string, { readonly servers: readonly ResolvedServer[]; readonly at: number }>();
const SESSION_CACHE = new Map<string, PageSession>();

export function extractManifestUrl(html: string): string | null {
  const cdnHost = process.env.MEDIA_CDN_HOST?.trim();
  if (cdnHost) {
    const escaped = cdnHost.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hostRe = new RegExp(`https?:\\/\\/${escaped}\\/[^"'\\s<>\\\\]+\\.m3u8(?:\\?[^"'\\s<>\\\\]*)?`, "i");
    const preferred = hostRe.exec(html)?.[0];
    if (preferred) return preferred;
  }
  return IMG_MEDIA_M3U8_RE.exec(html)?.[0] ?? GENERIC_M3U8_RE.exec(html)?.[0] ?? null;
}

function parseVidlyRsc(html: string): { readonly token: string | null; readonly payload: SealedPayload | null } {
  const chunks: string[] = [];
  const pushRe = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  let match: RegExpExecArray | null;
  while ((match = pushRe.exec(html)) !== null) {
    try { chunks.push(JSON.parse(`"${match[1]}"`) as string) } catch { }
  }
  if (chunks.length === 0) return { token: null, payload: null };

  const rsc = chunks.join("");
  const token = rsc.match(/"token":"([^"]+)"/)?.[1] ?? null;

  let sealed: string | null = null;
  const tRow = /:T([0-9a-fA-F]+),(v1\.)/.exec(rsc);
  if (tRow) {
    const byteLen = parseInt(tRow[1], 16);
    const start = tRow.index + tRow[0].length - 3;
    sealed = rsc.slice(start, start + byteLen);
  } else {
    sealed = rsc.match(/"(v1\.[A-Za-z0-9_-]+)"/)?.[1] ?? null;
  }

  const decoded = sealed ? decryptSealedPayload(sealed) : null;
  const payload = decoded && typeof decoded === "object" ? (decoded as SealedPayload) : null;
  return { token, payload };
}

function pickHlsStreams(streams: readonly SealedStream[] | undefined): readonly (SealedStream & { readonly url: string })[] {
  if (!streams || streams.length === 0) return [];
  const hls = streams.filter(
    (s): s is SealedStream & { readonly url: string } =>
      typeof s.url === "string" && s.url.length > 0 && (s.type === "hls" || !s.type),
  );
  return [...hls].sort((a, b) => {
    const aEn = !a.language || /^(original|eng|en)/i.test(a.language) ? 0 : 1;
    const bEn = !b.language || /^(original|eng|en)/i.test(b.language) ? 0 : 1;
    return aEn - bEn;
  });
}

const PROBE_HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" };

async function probeInitCodec(
  masterText: string,
  masterUrl: string,
  referer: string,
  signal?: AbortSignal,
): Promise<{ readonly hasAvc: boolean; readonly hevcOnly: boolean } | null> {
  const lines = masterText.split(/\r?\n/);
  let variantUri: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimStart().startsWith("#EXT-X-STREAM-INF")) {
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j].trim();
        if (l && !l.startsWith("#")) { variantUri = l; break; }
      }
      break;
    }
  }
  if (!variantUri) return null;

  const base = new URL(masterUrl);
  const origin = new URL(referer).origin;
  const probeSignal = signal ? AbortSignal.any([AbortSignal.timeout(1_500), signal]) : AbortSignal.timeout(1_500);
  try {
    const variantUrl = new URL(variantUri, base).toString();
    const variantRes = await fetch(variantUrl, {
      headers: { ...PROBE_HEADERS, Referer: referer, Origin: origin },
      signal: probeSignal,
    });
    if (!variantRes.ok) return null;
    const variantText = await variantRes.text();

    const mapMatch = variantText.match(/#EXT-X-MAP:URI="([^"]+)"/i);
    if (!mapMatch) return null;

    const initUrl = new URL(mapMatch[1], variantRes.url || variantUrl).toString();
    const initRes = await fetch(initUrl, {
      headers: { ...PROBE_HEADERS, Referer: referer, Origin: origin },
      signal: probeSignal,
    });
    if (!initRes.ok) return null;
    const bytes = new Uint8Array(await initRes.arrayBuffer());
    const profile = detectCodecFromInitSegment(bytes);
    return { hasAvc: profile.hasAvc, hevcOnly: profile.hevcOnly };
  } catch { return null; }
}

async function probeManifest(
  url: string,
  referer: string,
  signal?: AbortSignal,
  cookie?: string,
): Promise<{ readonly audioCount: number; readonly hasAvc: boolean; readonly hevcOnly: boolean }> {
  const res = await fetchUpstreamText(url, referer, 2_500, signal, { isManifest: true, cookie });
  if (!res) return { audioCount: 0, hasAvc: false, hevcOnly: false };
  const profile = getHlsCodecProfile(res.text);
  const audioCount = (res.text.match(/^#EXT-X-MEDIA:TYPE=AUDIO\b/gm) ?? []).length;

  if (!profile.codecsDeclared) {
    const initProfile = await probeInitCodec(res.text, res.finalUrl, referer, signal);
    if (initProfile) return { audioCount, ...initProfile };
  }

  return { audioCount, hasAvc: profile.hasAvc, hevcOnly: profile.hevcOnly };
}

function formatCatalogLabel(providerId: string, rawLabel?: string, rawTag?: string): string {
  const baseLabel = rawLabel?.trim() || providerId.charAt(0).toUpperCase() + providerId.slice(1);
  if (/\([^)]+\)$/.test(baseLabel)) return baseLabel;
  const tag = rawTag?.trim() || PROVIDER_TAG_FALLBACK[providerId];
  return tag ? `${baseLabel} (${tag})` : baseLabel;
}

async function buildCandidateFromStreams(
  providerId: string,
  providerLabel: string,
  streams: readonly (SealedStream & { readonly url: string })[],
  probeEmbeddedAudio: boolean,
  signal?: AbortSignal,
  cookies?: string,
  probeCodecs = false,
): Promise<CandidateResult | null> {
  if (streams.length === 0) return null;
  const now = Date.now();
  const primaryUrl = streams[0].url;
  const distinctLangs = new Set(streams.map((s) => s.language?.trim()).filter(Boolean));
  const shouldProbeAudio = distinctLangs.size <= 1 && (probeEmbeddedAudio || EMBEDDED_AUDIO_PROVIDERS.has(providerId));
  const shouldProbe = probeCodecs || shouldProbeAudio;
  const probed = shouldProbe ? await probeManifest(primaryUrl, getMediaReferer(), signal, cookies) : { audioCount: 0, hasAvc: false, hevcOnly: false };
  const audioCount = shouldProbeAudio ? probed.audioCount : 0;
  const multiAudioBonus = audioCount > 1 ? 100 + audioCount : 0;
  const multiStreamBonus = distinctLangs.size > 1 ? 85 + distinctLangs.size : 0;
  const avcBonus = probed.hasAvc ? 500 : 0;
  const hevcPenalty = probed.hevcOnly ? -1000 : 0;
  const score = avcBonus + multiAudioBonus + multiStreamBonus + (QUALITY_BONUS[providerId] ?? 5) + hevcPenalty;

  if (distinctLangs.size > 1) {
    return {
      providerId,
      score,
      hevcOnly: probed.hevcOnly,
      servers: streams.map((s, idx) => ({
        id: `${providerId}-${idx}`,
        providerId,
        label: s.language ? `${providerLabel} · ${s.language}` : providerLabel,
        url: s.url,
        cookie: cookies,
        resolvedAt: now,
      })),
    };
  }

  const tag = audioCount > 1 ? `${audioCount} Audio` : PROVIDER_TAG_FALLBACK[providerId];
  return {
    providerId,
    score,
    hevcOnly: probed.hevcOnly,
    servers: [
      {
        id: providerId,
        providerId,
        label: tag ? `${providerLabel} (${tag})` : providerLabel,
        url: primaryUrl,
        cookie: cookies,
        resolvedAt: now,
      },
    ],
  };
}

type ProviderFetchOutcome =
  | { readonly status: "ok"; readonly candidate: CandidateResult }
  | { readonly status: "empty"; readonly providerId: string }
  | { readonly status: "transient" };

async function fetchProviderCandidate(
  base: string,
  pageReferer: string,
  kind: "movie" | "tv",
  tmdbId: string,
  token: string,
  providerId: string,
  providerLabel: string,
  season?: number,
  episode?: number,
  signal?: AbortSignal,
  cookies?: string,
  skipCache?: boolean,
): Promise<ProviderFetchOutcome> {
  const qs = new URLSearchParams({ kind, provider: providerId, t: token, tmdb: tmdbId });
  if (kind === "tv") {
    qs.set("s", String(season ?? 1));
    qs.set("e", String(episode ?? 1));
  }
  const sourcesBudget = Math.min(getFetchBudgetMs(), 15_000);
  const res = await fetchUpstreamText(`${base}/api/sources?${qs.toString()}`, pageReferer, sourcesBudget, signal, {
    cookie: cookies,
    isApi: true,
    skipCache,
  });
  if (!res) {
    logFailure("UPSTREAM_ERROR", `sources:${providerId}`, 0, { tmdb: tmdbId });
    return { status: "transient" };
  }
  const decoded = decryptSealedPayload(res.text);
  if (!decoded || typeof decoded !== "object") {
    logFailure("DECRYPT_FAIL", `sources:${providerId}`, 0, { bodyLen: res.text.length });
    return { status: "transient" };
  }

  const streams = pickHlsStreams((decoded as SealedPayload).streams);
  if (streams.length === 0) return { status: "empty", providerId };
  const candidate = await buildCandidateFromStreams(providerId, providerLabel, streams, false, signal, res.cookies ?? cookies, true);
  return candidate ? { status: "ok", candidate } : { status: "empty", providerId };
}

function buildMediaKey(kind: "movie" | "tv", tmdbId: string, season?: number, episode?: number): string {
  return kind === "tv" ? `tv/${tmdbId}/${season ?? 1}/${episode ?? 1}` : `movie/${tmdbId}`;
}

async function fetchSealedFromApi(
  base: string,
  pageReferer: string,
  kind: string,
  tmdbId: string,
  token: string,
  signal?: AbortSignal,
  cookies?: string,
): Promise<SealedPayload | null> {
  const qs = new URLSearchParams({ kind, provider: "", t: token, tmdb: tmdbId });
  const apiUrl = `${base}/api/sources?${qs.toString()}`;
  console.log("[fetchSealedFromApi] calling:", apiUrl.slice(0, 120));
  const res = await fetchUpstreamText(
    apiUrl,
    pageReferer,
    15_000,
    signal,
    { isApi: true, skipCache: true, cookie: cookies },
  );
  console.log("[fetchSealedFromApi] result:", res ? `len=${res.text.length} prefix=${res.text.slice(0, 10)}` : "null");
  if (!res) return null;
  const decoded = decryptSealedPayload(res.text);
  return decoded && typeof decoded === "object" ? (decoded as SealedPayload) : null;
}

async function loadPageSession(key: string, forceFresh = false): Promise<PageSession | null> {
  if (!forceFresh) {
    const cached = SESSION_CACHE.get(key);
    if (cached && Date.now() - cached.at < SESSION_TTL_MS) return cached;
  }
  const base = getMediaBaseUrl();
  const pageUrl = `${base}/${key}`;
  const pageTimeoutMs = process.env.VERCEL ? 45_000 : 25_000;
  const upstream = await fetchUpstreamText(pageUrl, getMediaReferer(), pageTimeoutMs, undefined, { skipCache: forceFresh });
  if (!upstream) return null;
  let { token, payload } = parseVidlyRsc(upstream.text);

  if (token && !payload) {
    const parts = key.split("/");
    const kind = parts[0] === "tv" ? "tv" : "movie";
    const tmdbId = parts[1];
    console.log("[vidly-resolve] sealed null, fetching from API", { kind, tmdbId, tokenLen: token.length });
    payload = await fetchSealedFromApi(base, pageUrl, kind, tmdbId, token, undefined, upstream.cookies);
    console.log("[vidly-resolve] API fetch result:", payload ? `OK servers=${(payload as any).servers?.length}` : "FAILED");
  }

  const session: PageSession = {
    pageUrl,
    token,
    payload,
    cookies: upstream.cookies,
    html: upstream.text,
    at: Date.now(),
  };
  SESSION_CACHE.set(key, session);
  return session;
}

export async function resolveManifests(
  kind: "movie" | "tv",
  tmdbId: string,
  season?: number,
  episode?: number,
): Promise<readonly ResolvedServer[]> {
  await io();
  const key = buildMediaKey(kind, tmdbId, season, episode);
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.servers;

  const session = await loadPageSession(key);
  if (!session) return [];

  const { payload, cookies, html } = session;
  const initialProvider = payload?.provider?.id ?? "";
  const initialLabel = payload?.provider?.label ?? "Edge";
  const initialStreams = pickHlsStreams(payload?.streams);
  const allCatalog = (payload?.servers ?? []).filter((s) => !HEVC_ONLY_PROVIDERS.has(s.id));

  const servers: ResolvedServer[] = [];

  if (initialStreams.length > 0 && !HEVC_ONLY_PROVIDERS.has(initialProvider)) {
    const id = initialProvider || "edge";
    servers.push({
      id, providerId: id,
      label: formatCatalogLabel(id, initialLabel),
      url: initialStreams[0].url,
      cookie: cookies,
      resolvedAt: Date.now(),
    });
  }

  if (servers.length === 0) {
    const fallbackUrl = extractManifestUrl(html);
    if (fallbackUrl) {
      const id = initialProvider || "edge";
      servers.push({
        id, providerId: id,
        label: formatCatalogLabel(id, initialLabel),
        url: fallbackUrl,
        cookie: cookies,
        resolvedAt: Date.now(),
      });
    }
  }

  if (session.token && allCatalog.length > 0) {
    const resolvedProviders = new Set(servers.map((s) => s.providerId));
    const unresolved = allCatalog.filter((s) => !resolvedProviders.has(s.id));
    const topPicks = [...unresolved].sort((a, b) => (QUALITY_BONUS[b.id] ?? 5) - (QUALITY_BONUS[a.id] ?? 5)).slice(0, 3);
    if (topPicks.length > 0) {
      const base = getMediaBaseUrl();
      const results = await Promise.allSettled(
        topPicks.map((s) =>
          fetchProviderCandidate(base, session.pageUrl, kind, tmdbId, session.token!, s.id, s.label ?? s.id, season, episode, undefined, cookies),
        ),
      );
      for (const r of results) {
        if (r.status === "fulfilled" && r.value.status === "ok") {
          servers.push(...r.value.candidate.servers);
        }
      }
    }
  }

  const resolvedIds = new Set(servers.map((s) => s.id));
  for (const s of allCatalog) {
    if (resolvedIds.has(s.id)) continue;
    servers.push({
      id: s.id, providerId: s.id,
      label: formatCatalogLabel(s.id, s.label, s.tag),
      url: "", resolvedAt: 0,
    });
  }

  const playableCount = servers.filter((s) => s.url.length > 0).length;
  if (servers.length > 0) {
    const cacheTtl = playableCount >= 2 ? TTL_MS : 10_000;
    CACHE.set(key, { servers, at: Date.now() - (TTL_MS - cacheTtl) });
  }
  return servers;
}

export async function resolveProviderManifests(kind: "movie" | "tv", tmdbId: string, providerId: string, season?: number, episode?: number): Promise<readonly ResolvedServer[]> {
  if (!providerId || HEVC_ONLY_PROVIDERS.has(providerId)) return [];
  const key = buildMediaKey(kind, tmdbId, season, episode);
  const base = getMediaBaseUrl();

  const tryWithSession = async (session: PageSession, skipApiCache: boolean): Promise<ProviderFetchOutcome> => {
    if (session.payload?.failed?.some((f) => f.id === providerId)) { return { status: "empty", providerId } }
    const meta = session.payload?.servers?.find((s) => s.id === providerId);
    const label = meta?.label ?? (session.payload?.provider?.id === providerId ? session.payload.provider.label : undefined) ?? providerId;

    if ((session.payload?.provider?.id ?? "edge") === providerId) {
      const streams = pickHlsStreams(session.payload?.streams);
      if (streams.length > 0) {
        const built = await buildCandidateFromStreams(providerId, label, streams, true, undefined, session.cookies, true);
        return built ? { status: "ok", candidate: built } : { status: "empty", providerId };
      }
    }

    if (session.token) {
      return fetchProviderCandidate(
        base, session.pageUrl, kind, tmdbId,
        session.token, providerId, label,
        season, episode, undefined, session.cookies, skipApiCache,
      );
    }
    return { status: "transient" };
  };

  const cachedSession = SESSION_CACHE.get(key);
  const hadFreshCached = Boolean(cachedSession && Date.now() - cachedSession.at < SESSION_TTL_MS);
  if (hadFreshCached && cachedSession) {
    const fromCached = await tryWithSession(cachedSession, false);
    if (fromCached.status === "ok") return fromCached.candidate.servers;
    if (fromCached.status === "empty") return [];
  }

  const freshSession = await loadPageSession(key, true);
  if (freshSession) {
    const fromFresh = await tryWithSession(freshSession, true);
    if (fromFresh.status === "ok") return fromFresh.candidate.servers;
    if (fromFresh.status === "empty") return [];
    await new Promise((r) => setTimeout(r, 1_500));
    const retried = await tryWithSession(freshSession, true);
    if (retried.status === "ok") return retried.candidate.servers;
  }

  return [];
}

export type ResolveContext = {
  readonly token: string;
  readonly upstreamBase: string;
  readonly cookie?: string;
};

export async function getResolveContext(
  kind: "movie" | "tv",
  tmdbId: string,
  season?: number,
  episode?: number,
): Promise<ResolveContext | null> {
  const key = buildMediaKey(kind, tmdbId, season, episode);
  const session = await loadPageSession(key);
  if (!session?.token) return null;
  return { token: session.token, upstreamBase: getMediaBaseUrl(), cookie: session.cookies };
}

export async function resolveManifest(kind: "movie" | "tv", tmdbId: string, season?: number, episode?: number): Promise<string | null> {
  const servers = await resolveManifests(kind, tmdbId, season, episode);
  return servers.find((s) => s.url.length > 0)?.url ?? null;
}
