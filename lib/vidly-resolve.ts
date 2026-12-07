import { io } from "next/cache";
import { decryptSealedPayload } from "./media/decrypt";
import { fetchUpstreamText, getMediaBaseUrl, getMediaReferer } from "./hls-proxy";

const GENERIC_M3U8_RE = /https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/i;
const THUMBNAIL_PATH_RE = /\/(?:tiles?|sprites?|thumb(?:nails?)?|storyboards?|previews?|iframes?)(?:\/|\.|$)/i;
const IMAGE_FILE_RE = /\.(?:png|jpe?g|webp)(?:[?#]|$)/i;
const TTL_MS = 45_000;
const SESSION_TTL_MS = 20_000;
const RACE_DEADLINE_MS = 3_200;

const HEVC_ONLY_PROVIDERS = new Set(["prism"]);

const QUALITY_BONUS: Readonly<Record<string, number>> = {
  zephyr: 30,
  comet: 25,
  citadel: 20,
  flux: 18,
  ember: 16,
  nimbus: 12,
};

const PROVIDER_TAG_FALLBACK: Readonly<Record<string, string>> = {
  zephyr: "4K",
  comet: "HD",
  nimbus: "HD",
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
  return GENERIC_M3U8_RE.exec(html)?.[0] ?? null;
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
      typeof s.url === "string" &&
      s.url.length > 0 &&
      (s.type === "hls" || !s.type) &&
      !THUMBNAIL_PATH_RE.test(s.url) &&
      !IMAGE_FILE_RE.test(s.url),
  );
  return [...hls].sort((a, b) => {
    const aEn = !a.language || /^(original|eng|en)/i.test(a.language) ? 0 : 1;
    const bEn = !b.language || /^(original|eng|en)/i.test(b.language) ? 0 : 1;
    return aEn - bEn;
  });
}

async function countManifestAudioTracks(url: string, referer: string, signal?: AbortSignal): Promise<number> {
  const res = await fetchUpstreamText(url, referer, 2_500, signal);
  if (!res) return 0;
  return (res.text.match(/^#EXT-X-MEDIA:TYPE=AUDIO\b/gm) ?? []).length;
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
): Promise<CandidateResult | null> {
  if (streams.length === 0) return null;
  const now = Date.now();
  const primaryUrl = streams[0].url;
  const distinctLangs = new Set(streams.map((s) => s.language?.trim()).filter(Boolean));
  const shouldProbe = distinctLangs.size <= 1 && (probeEmbeddedAudio || EMBEDDED_AUDIO_PROVIDERS.has(providerId));
  const audioCount = shouldProbe ? await countManifestAudioTracks(primaryUrl, getMediaReferer(), signal) : 0;
  const multiAudioBonus = audioCount > 1 ? 100 + audioCount : 0;
  const multiStreamBonus = distinctLangs.size > 1 ? 85 + distinctLangs.size : 0;
  const score = multiAudioBonus + multiStreamBonus + (QUALITY_BONUS[providerId] ?? 5);

  if (distinctLangs.size > 1) {
    return {
      providerId,
      score,
      servers: streams.map((s, idx) => ({
        id: `${providerId}-${idx}`,
        providerId,
        label: s.language ? `${providerLabel} · ${s.language}` : providerLabel,
        url: s.url,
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
        resolvedAt: now,
      },
    ],
  };
}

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
): Promise<CandidateResult | null> {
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
  if (!res) return null;
  const decoded = decryptSealedPayload(res.text);
  if (!decoded || typeof decoded !== "object") return null;

  const streams = pickHlsStreams((decoded as SealedPayload).streams);
  return buildCandidateFromStreams(providerId, providerLabel, streams, false, signal);
}

async function raceCandidates(
  tasks: readonly { readonly id: string; readonly run: (signal: AbortSignal) => Promise<CandidateResult | null> }[],
  hasInitialStream: boolean,
): Promise<readonly CandidateResult[]> {
  if (tasks.length === 0) return [];
  const controller = new AbortController();
  const collected: CandidateResult[] = [];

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
      task.run(controller.signal).then((res) => { if (res) collected.push(res) })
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

  return collected;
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

  let initialCandidate: CandidateResult | null = null;
  if (initialStreams.length > 0 && !HEVC_ONLY_PROVIDERS.has(initialProvider)) {
    initialCandidate = await buildCandidateFromStreams(
      initialProvider || "edge",
      initialLabel,
      initialStreams,
      true,
    );
  }

  const failedIds = new Set<string>([
    ...HEVC_ONLY_PROVIDERS,
    ...(payload?.failed?.map((f) => f.id) ?? []),
  ]);
  const catalog = (payload?.servers ?? []).filter((s) => !failedIds.has(s.id));

  let candidateResults: readonly CandidateResult[] = [];
  if (token && catalog.length > 0) {
    const toFetch = catalog.filter((s) => s.id !== initialProvider);
    candidateResults = await raceCandidates(
      toFetch.map((s) => ({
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
      initialCandidate !== null,
    );
  }

  if (initialCandidate || candidateResults.length > 0) {
    const resolvedProviderIds = new Set<string>([
      ...(initialCandidate ? [initialCandidate.providerId] : []),
      ...candidateResults.map((c) => c.providerId),
    ]);
    const rankedOthers = [...candidateResults]
      .sort((a, b) => b.score - a.score)
      .flatMap((c) => c.servers);
    const resolvedServers = [
      ...(initialCandidate ? initialCandidate.servers : []),
      ...rankedOthers,
    ];

    // Keep any remaining servers from the upstream catalog selectable on-demand
    // so Vercel IP blocks or SSR race deadlines never hide the server switcher.
    const lazyCatalogServers: ResolvedServer[] = catalog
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
  const lazyCatalogServers: ResolvedServer[] = catalog
    .filter((s) => s.id !== fallbackId)
    .map((s) => ({
      id: s.id,
      providerId: s.id,
      label: formatCatalogLabel(s.id, s.label, s.tag),
      url: "",
      resolvedAt: 0,
    }));

  const servers: ResolvedServer[] = [
    { id: fallbackId, providerId: fallbackId, label: initialLabel, url: fallback, resolvedAt: Date.now() },
    ...lazyCatalogServers,
  ];
  CACHE.set(key, { servers, at: Date.now() });
  return servers;
}

export async function resolveProviderManifests(
  kind: "movie" | "tv",
  tmdbId: string,
  providerId: string,
  season?: number,
  episode?: number,
): Promise<readonly ResolvedServer[]> {
  if (!providerId || HEVC_ONLY_PROVIDERS.has(providerId)) return [];
  const key = buildMediaKey(kind, tmdbId, season, episode);
  const base = getMediaBaseUrl();

  const tryWithSession = async (session: PageSession, skipApiCache: boolean): Promise<CandidateResult | null> => {
    const meta = session.payload?.servers?.find((s) => s.id === providerId);
    const label = meta?.label ?? (session.payload?.provider?.id === providerId ? session.payload.provider.label : undefined) ?? providerId;

    if ((session.payload?.provider?.id ?? "edge") === providerId) {
      const streams = pickHlsStreams(session.payload?.streams);
      if (streams.length > 0) {
        return buildCandidateFromStreams(providerId, label, streams, true);
      }
    }

    if (session.token) {
      const res = await fetchProviderCandidate(
        base,
        session.pageUrl,
        kind,
        tmdbId,
        session.token,
        providerId,
        label,
        season,
        episode,
        undefined,
        session.cookies,
        skipApiCache,
      );
      if (res && res.servers.length > 0) return res;
    }
    return null;
  };

  // 1. Try cached page session first for fast switching
  const cachedSession = SESSION_CACHE.get(key);
  const hadFreshCached = Boolean(cachedSession && Date.now() - cachedSession.at < SESSION_TTL_MS);
  if (hadFreshCached && cachedSession) {
    const fromCached = await tryWithSession(cachedSession, false);
    if (fromCached) return fromCached.servers;
  }

  // 2. Mint a fresh page session (new token + cookies on same Lambda egress IP) and retry
  const freshSession = await loadPageSession(key, true);
  if (freshSession) {
    const fromFresh = await tryWithSession(freshSession, true);
    if (fromFresh) return fromFresh.servers;
  }

  // 3. Fallback: direct provider page navigation (?provider=<id>) when /api/sources is blocked on Vercel
  for (const paramName of ["provider", "server"] as const) {
    const directUrl = `${base}/${key}?${paramName}=${encodeURIComponent(providerId)}`;
    const pageRes = await fetchUpstreamText(directUrl, `${base}/${key}`, 5_500, undefined, {
      cookie: freshSession?.cookies,
      skipCache: true,
    });
    if (!pageRes) continue;
    const { payload } = parseVidlyRsc(pageRes.text);
    const returnedProvider = payload?.provider?.id;
    if (returnedProvider && returnedProvider !== providerId) continue;
    const streams = pickHlsStreams(payload?.streams);
    if (streams.length > 0) {
      const label = payload?.provider?.label ?? providerId;
      const built = await buildCandidateFromStreams(providerId, label, streams, true);
      if (built) return built.servers;
    }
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
