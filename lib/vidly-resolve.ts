import { io } from "next/cache";
import { decryptSealedPayload } from "./media/decrypt";
import { fetchUpstreamText, getMediaBaseUrl, getMediaReferer } from "./hls-proxy";

const IMG_MEDIA_M3U8_RE = /https:\/\/img\.[a-z0-9.-]+\/media\/[^"'\\\s<>]+\.m3u8/i;
const GENERIC_M3U8_RE = /https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/i;
const TTL_MS = 45_000;
const SESSION_TTL_MS = 20_000;
const RACE_DEADLINE_MS = 900;

const HEVC_ONLY_PROVIDERS = new Set(["prism"]);

const QUALITY_BONUS: Readonly<Record<string, number>> = {
  comet: 28,
  citadel: 24,
  flux: 22,
  ember: 20,
  singularity: 18,
  nimbus: 16,
  orbit: 15,
  zephyr: 10,
};

const PROVIDER_TAG_FALLBACK: Readonly<Record<string, string>> = {
  zephyr: "4K",
  comet: "HD",
  nimbus: "HD",
  orbit: "HD",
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

function isHevcOnlyManifest(manifestText: string): boolean {
  const streamInfs = manifestText.match(/^#EXT-X-STREAM-INF:[^\r\n]*/gm);
  if (!streamInfs || streamInfs.length === 0) return false;
  const codecsList = streamInfs
    .map((line) => /CODECS="([^"]+)"/i.exec(line)?.[1] ?? "")
    .filter(Boolean);
  if (codecsList.length === 0) return false;
  const hasHevc = codecsList.some((c) => /(?:^|,)\s*(?:hvc1|hev1)\./i.test(c));
  const hasCompatible = codecsList.some((c) => /(?:^|,)\s*(?:avc1|vp09|vp9|av01)\./i.test(c));
  return hasHevc && !hasCompatible;
}

async function probeManifest(
  url: string,
  referer: string,
  signal?: AbortSignal,
): Promise<{ readonly audioCount: number; readonly hevcOnly: boolean }> {
  const res = await fetchUpstreamText(url, referer, 2_500, signal, { isManifest: true });
  if (!res) return { audioCount: 0, hevcOnly: false };
  return {
    audioCount: (res.text.match(/^#EXT-X-MEDIA:TYPE=AUDIO\b/gm) ?? []).length,
    hevcOnly: isHevcOnlyManifest(res.text),
  };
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
): Promise<CandidateResult | null> {
  if (streams.length === 0) return null;
  const now = Date.now();
  const primaryUrl = streams[0].url;
  const distinctLangs = new Set(streams.map((s) => s.language?.trim()).filter(Boolean));
  const shouldProbe = distinctLangs.size <= 1 && (probeEmbeddedAudio || EMBEDDED_AUDIO_PROVIDERS.has(providerId));
  const probed = shouldProbe ? await probeManifest(primaryUrl, getMediaReferer(), signal) : { audioCount: 0, hevcOnly: false };
  const audioCount = probed.audioCount;
  const multiAudioBonus = audioCount > 1 ? 100 + audioCount : 0;
  const multiStreamBonus = distinctLangs.size > 1 ? 85 + distinctLangs.size : 0;
  const hevcPenalty = probed.hevcOnly ? -1000 : 0;
  const score = multiAudioBonus + multiStreamBonus + (QUALITY_BONUS[providerId] ?? 5) + hevcPenalty;

  if (distinctLangs.size > 1) {
    return {
      providerId,
      score,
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
  const res = await fetchUpstreamText(`${base}/api/sources?${qs.toString()}`, pageReferer, 4_500, signal, {
    cookie: cookies,
    isApi: true,
    skipCache,
  });
  if (!res) return { status: "transient" };
  const decoded = decryptSealedPayload(res.text);
  if (!decoded || typeof decoded !== "object") return { status: "transient" };

  const streams = pickHlsStreams((decoded as SealedPayload).streams);
  if (streams.length === 0) return { status: "empty", providerId };
  const candidate = await buildCandidateFromStreams(providerId, providerLabel, streams, false, signal, res.cookies ?? cookies);
  return candidate ? { status: "ok", candidate } : { status: "empty", providerId };
}

async function raceCandidates(
  tasks: readonly { readonly id: string; readonly run: (signal: AbortSignal) => Promise<ProviderFetchOutcome> }[],
  hasInitialStream: boolean,
): Promise<{ readonly candidates: readonly CandidateResult[]; readonly emptyIds: ReadonlySet<string> }> {
  if (tasks.length === 0) return { candidates: [], emptyIds: new Set() };
  const controller = new AbortController();
  const collected: CandidateResult[] = [];
  const emptyIds = new Set<string>();

  await new Promise<void>((resolve) => {
    let done = false;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      controller.abort();
      resolve();
    };

    const startDeadlineIfReady = (): void => {
      if ((hasInitialStream || collected.length > 0) && deadlineTimer === null) {
        deadlineTimer = setTimeout(finish, RACE_DEADLINE_MS);
      }
    };

    if (hasInitialStream) startDeadlineIfReady();

    let remaining = tasks.length;
    for (const task of tasks) {
      task.run(controller.signal).then((outcome) => {
        if (outcome.status === "ok") collected.push(outcome.candidate);
        else if (outcome.status === "empty") emptyIds.add(outcome.providerId);
      })
        .catch(() => undefined).finally(() => {
          remaining -= 1;
          if (remaining === 0) {
            finish();
            return;
          }
          startDeadlineIfReady();
        });
    }
  });

  return { candidates: collected, emptyIds };
}

function buildMediaKey(kind: "movie" | "tv", tmdbId: string, season?: number, episode?: number): string {
  return kind === "tv" ? `tv/${tmdbId}/${season ?? 1}/${episode ?? 1}` : `movie/${tmdbId}`;
}

async function loadPageSession(key: string, forceFresh = false): Promise<PageSession | null> {
  if (!forceFresh) {
    const cached = SESSION_CACHE.get(key);
    if (cached && Date.now() - cached.at < SESSION_TTL_MS) return cached;
  }
  const base = getMediaBaseUrl();
  const pageUrl = `${base}/${key}`;
  const upstream = await fetchUpstreamText(pageUrl, getMediaReferer(), 6_000, undefined, { skipCache: forceFresh });
  if (!upstream) return null;
  const { token, payload } = parseVidlyRsc(upstream.text);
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

  const base = getMediaBaseUrl();
  const session = await loadPageSession(key);
  if (!session) return [];

  const { token, payload, cookies, pageUrl, html } = session;
  const initialProvider = payload?.provider?.id ?? "";
  const initialLabel = payload?.provider?.label ?? "Edge";
  const initialStreams = pickHlsStreams(payload?.streams);

  const initialPromise: Promise<CandidateResult | null> =
    initialStreams.length > 0 && !HEVC_ONLY_PROVIDERS.has(initialProvider)
      ? buildCandidateFromStreams(
          initialProvider || "edge",
          initialLabel,
          initialStreams,
          true,
          undefined,
          cookies,
        )
      : Promise.resolve(null);

  const failedIds = new Set<string>([
    ...HEVC_ONLY_PROVIDERS,
    ...(payload?.failed?.map((f) => f.id) ?? []),
  ]);
  const allCatalog = (payload?.servers ?? []).filter((s) => !HEVC_ONLY_PROVIDERS.has(s.id));
  const probeableCatalog = allCatalog.filter((s) => !failedIds.has(s.id));

  const hasLikelyInitial = initialStreams.length > 0 && !HEVC_ONLY_PROVIDERS.has(initialProvider);
  const racePromise =
    token && probeableCatalog.length > 0
      ? raceCandidates(
          probeableCatalog
            .filter((s) => s.id !== initialProvider)
            .map((s) => ({
              id: s.id,
              run: (signal) =>
                fetchProviderCandidate(
                  base,
                  pageUrl,
                  kind,
                  tmdbId,
                  token,
                  s.id,
                  s.label ?? s.id,
                  season,
                  episode,
                  signal,
                  cookies,
                ),
            })),
          hasLikelyInitial,
        )
      : Promise.resolve({ candidates: [] as readonly CandidateResult[], emptyIds: new Set<string>() });

  const [initialCandidate, raced] = await Promise.all([initialPromise, racePromise]);
  const candidateResults = raced.candidates;

  if (initialCandidate || candidateResults.length > 0) {
    const resolvedProviderIds = new Set<string>([
      ...(initialCandidate ? [initialCandidate.providerId] : []),
      ...candidateResults.map((c) => c.providerId),
    ]);
    const allResolved = [
      ...(initialCandidate ? [initialCandidate] : []),
      ...candidateResults,
    ].sort((a, b) => b.score - a.score);
    const resolvedServers = allResolved.flatMap((c) => c.servers);

    // Keep all catalog servers visible in the switcher; if a user selects one that has
    // no stream, WatchPlayer automatically falls back to the best resolved server.
    const lazyCatalogServers: ResolvedServer[] = allCatalog
      .filter((s) => !resolvedProviderIds.has(s.id))
      .map((s) => ({
        id: s.id,
        providerId: s.id,
        label: formatCatalogLabel(s.id, s.label, s.tag),
        url: "",
        resolvedAt: 0,
      }));

    const combined = [...resolvedServers, ...lazyCatalogServers];
    CACHE.set(key, { servers: combined, at: Date.now() });
    return combined;
  }

  const fallback = initialStreams[0]?.url ?? extractManifestUrl(html);
  if (!fallback) return [];

  const fallbackId = initialProvider || "edge";
  const lazyCatalogServers: ResolvedServer[] = allCatalog
    .filter((s) => s.id !== fallbackId)
    .map((s) => ({
      id: s.id, providerId: s.id,
      label: formatCatalogLabel(s.id, s.label, s.tag),
      url: "", resolvedAt: 0,
    }));

  const servers: ResolvedServer[] = [{ id: fallbackId, providerId: fallbackId, label: initialLabel, url: fallback, cookie: cookies, resolvedAt: Date.now() },
  ...lazyCatalogServers,
  ];
  CACHE.set(key, { servers, at: Date.now() });
  return servers;
}

export async function resolveProviderManifests(kind: "movie" | "tv", tmdbId: string, providerId: string, season?: number, episode?: number): Promise<readonly ResolvedServer[]> {
  if (!providerId || HEVC_ONLY_PROVIDERS.has(providerId)) return [];
  const key = buildMediaKey(kind, tmdbId, season, episode);
  const base = getMediaBaseUrl();

  const tryWithSession = async (session: PageSession, skipApiCache: boolean): Promise<ProviderFetchOutcome> => {
    if (session.payload?.failed?.some((f) => f.id === providerId)) {
      return { status: "empty", providerId };
    }
    const meta = session.payload?.servers?.find((s) => s.id === providerId);
    const label = meta?.label ?? (session.payload?.provider?.id === providerId ? session.payload.provider.label : undefined) ?? providerId;

    if ((session.payload?.provider?.id ?? "edge") === providerId) {
      const streams = pickHlsStreams(session.payload?.streams);
      if (streams.length > 0) {
        const built = await buildCandidateFromStreams(providerId, label, streams, true, undefined, session.cookies);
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

  // Token expired (404) or transient error: mint a fresh page session and retry /api/sources
  const freshSession = await loadPageSession(key, true);
  if (freshSession) {
    const fromFresh = await tryWithSession(freshSession, true);
    if (fromFresh.status === "ok") return fromFresh.candidate.servers;
    if (fromFresh.status === "empty") return [];

    // Upstream 503 warmup backoff (matches vidly.pro client retry)
    await new Promise((r) => setTimeout(r, 1_500));
    const retried = await tryWithSession(freshSession, true);
    if (retried.status === "ok") return retried.candidate.servers;
  }

  return [];
}

export async function resolveManifest(
  kind: "movie" | "tv",
  tmdbId: string,
  season?: number,
  episode?: number,
): Promise<string | null> {
  const servers = await resolveManifests(kind, tmdbId, season, episode);
  return servers.find((s) => s.url.length > 0)?.url ?? null;
}
