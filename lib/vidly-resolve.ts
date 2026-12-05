import { io } from "next/cache";
import { decryptSealedPayload } from "./media/decrypt";
import { fetchUpstreamText, getMediaBaseUrl, getMediaReferer } from "./hls-proxy";

const GENERIC_M3U8_RE = /https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/i;
const TTL_MS = 60_000;
const RACE_DEADLINE_MS = 2_500;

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
  readonly label: string;
  readonly url: string;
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

type SealedPayload = {
  readonly provider?: { readonly id?: string; readonly label?: string };
  readonly servers?: readonly { readonly id: string; readonly label?: string; readonly tag?: string }[];
  readonly streams?: readonly SealedStream[];
  readonly failed?: readonly { readonly id: string }[];
};

const CACHE = new Map<string, { readonly servers: readonly ResolvedServer[]; readonly at: number }>();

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
    try {
      chunks.push(JSON.parse(`"${match[1]}"`) as string);
    } catch { }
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

function pickHlsStreams(streams: readonly SealedStream[] | undefined): readonly SealedStream[] {
  if (!streams || streams.length === 0) return [];
  const hls = streams.filter((s) => typeof s.url === "string" && (s.type === "hls" || !s.type));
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

async function fetchProviderCandidate(base: string, pageReferer: string, kind: "movie" | "tv", tmdbId: string, token: string, providerId: string, providerLabel: string, season?: number, episode?: number, signal?: AbortSignal): Promise<CandidateResult | null> {
  const qs = new URLSearchParams({ kind, provider: providerId, t: token, tmdb: tmdbId });
  if (kind === "tv") { qs.set("s", String(season ?? 1)); qs.set("e", String(episode ?? 1)); }
  const res = await fetchUpstreamText(`${base}/api/sources?${qs.toString()}`, pageReferer, 4_000, signal);
  if (!res) return null;
  const decoded = decryptSealedPayload(res.text);
  if (!decoded || typeof decoded !== "object") return null;

  const streams = pickHlsStreams((decoded as SealedPayload).streams);
  if (streams.length === 0 || !streams[0].url) return null;

  const primaryUrl = streams[0].url;
  const distinctLangs = new Set(streams.map((s) => s.language?.trim()).filter(Boolean));
  const audioCount = distinctLangs.size <= 1 && EMBEDDED_AUDIO_PROVIDERS.has(providerId) ? await countManifestAudioTracks(primaryUrl, getMediaReferer(), signal) : 0;
  const multiAudioBonus = audioCount > 1 ? 100 + audioCount : 0;
  const multiStreamBonus = distinctLangs.size > 1 ? 85 + distinctLangs.size : 0;
  const score = multiAudioBonus + multiStreamBonus + (QUALITY_BONUS[providerId] ?? 5);

  if (distinctLangs.size > 1) {
    return {
      providerId, score, servers: streams.filter((s): s is SealedStream & { readonly url: string } => typeof s.url === "string").map((s, idx) => ({
        id: `${providerId}-${idx}`,
        label: s.language ? `${providerLabel} · ${s.language}` : providerLabel,
        url: s.url,
      }))
    };
  }
  const tag = audioCount > 1 ? `${audioCount} Audio` : PROVIDER_TAG_FALLBACK[providerId];
  return { providerId, score, servers: [{ id: providerId, label: tag ? `${providerLabel} (${tag})` : providerLabel, url: primaryUrl }] };
}

async function raceCandidates(
  tasks: readonly { readonly id: string; readonly run: (signal: AbortSignal) => Promise<CandidateResult | null> }[],
): Promise<readonly CandidateResult[]> {
  if (tasks.length === 0) return [];
  const controller = new AbortController();
  const collected: CandidateResult[] = [];
  const settledIds = new Set<string>();
  const keyIds = tasks.map((t) => t.id).filter((id) => id === "zephyr" || id === "comet");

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
      if (collected.length > 0 && deadlineTimer === null) {
        deadlineTimer = setTimeout(finish, RACE_DEADLINE_MS);
      }
    };

    let remaining = tasks.length;
    for (const task of tasks) {
      task
        .run(controller.signal)
        .then((res) => {
          if (res) collected.push(res);
        })
        .catch(() => undefined)
        .finally(() => {
          settledIds.add(task.id);
          remaining -= 1;
          if (remaining === 0) {
            finish();
            return;
          }
          if (collected.length > 0 && keyIds.length > 0 && keyIds.every((k) => settledIds.has(k))) {
            finish();
            return;
          }
          startDeadlineIfReady();
        });
    }
  });

  return collected;
}

export async function resolveManifests(kind: "movie" | "tv", tmdbId: string, season?: number, episode?: number): Promise<readonly ResolvedServer[]> {
  await io();
  const key = kind === "tv" ? `tv/${tmdbId}/${season ?? 1}/${episode ?? 1}` : `movie/${tmdbId}`;
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.servers;

  const base = getMediaBaseUrl();
  const pageUrl = `${base}/${key}`;
  const upstream = await fetchUpstreamText(pageUrl, getMediaReferer(), 5_000);
  if (!upstream) return [];

  const { token, payload } = parseVidlyRsc(upstream.text);
  const initialProvider = payload?.provider?.id ?? "";
  const initialLabel = payload?.provider?.label ?? "Edge";
  const initialStreams = pickHlsStreams(payload?.streams);
  const initialUrl = initialStreams[0]?.url ?? null;
  if (initialUrl && !HEVC_ONLY_PROVIDERS.has(initialProvider)) {
    const initialAudioCount =
      initialStreams.length <= 1 ? await countManifestAudioTracks(initialUrl, getMediaReferer()) : initialStreams.length;
    if (initialAudioCount > 1 || !token || !payload?.servers) {
      const label = initialAudioCount > 1 ? `${initialLabel} (${initialAudioCount} Audio)` : initialLabel;
      const servers: ResolvedServer[] = [{ id: initialProvider || "edge", label, url: initialUrl }];
      CACHE.set(key, { servers, at: Date.now() });
      return servers;
    }
  }

  if (token && payload?.servers) {
    const skip = new Set<string>([
      initialProvider,
      ...HEVC_ONLY_PROVIDERS,
      ...(payload.failed?.map((f) => f.id) ?? []),
    ]);
    const candidates = payload.servers.filter((s) => !skip.has(s.id));

    const results = await raceCandidates(
      candidates.map((s) => ({
        id: s.id,
        run: (signal) =>
          fetchProviderCandidate(base, pageUrl, kind, tmdbId, token, s.id, s.label ?? s.id, season, episode, signal),
      })),
    );

    const ranked = [...results].sort((a, b) => b.score - a.score).flatMap((v) => v.servers);
    if (initialUrl && !HEVC_ONLY_PROVIDERS.has(initialProvider)) {
      const combined = [{ id: initialProvider || "edge", label: initialLabel, url: initialUrl }, ...ranked];
      CACHE.set(key, { servers: combined, at: Date.now() });
      return combined;
    }
    if (ranked.length > 0) {
      CACHE.set(key, { servers: ranked, at: Date.now() });
      return ranked;
    }
  }

  const fallback = initialUrl ?? extractManifestUrl(upstream.text);
  if (!fallback) return [];

  const servers: ResolvedServer[] = [{ id: initialProvider || "edge", label: initialLabel, url: fallback }];
  CACHE.set(key, { servers, at: Date.now() });
  return servers;
}

export async function resolveManifest(kind: "movie" | "tv", tmdbId: string, season?: number, episode?: number): Promise<string | null> {
  const servers = await resolveManifests(kind, tmdbId, season, episode);
  return servers[0]?.url ?? null;
}
