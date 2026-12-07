import { Suspense } from "react";
import type { Metadata } from "next";
import { AlertCircle } from "lucide-react";
import { getMovie, getTv } from "@/lib/tmdb";
import { BackLink } from "@/components/detail";
import { buildProxyUrl, getMediaBaseUrl, getMediaReferer } from "@/lib/hls-proxy";
import type { StreamSource } from "@/lib/streams";
import { resolveManifests } from "@/lib/vidly-resolve";
import { WatchPlayer } from "@/components/watch-player";
import { PlayerPlaceholder } from "@/components/player-placeholder";

type Params = PageProps<"/watch/[kind]/[id]">;

export const maxDuration = 30;

export function generateMetadata(): Metadata {
  return { title: "Watch" };
}

export default function WatchPage({ params, searchParams }: Params) {
  return (
    <div className="mx-auto w-full max-w-6xl px-3 pt-3 pb-24 sm:px-6 sm:pt-6 sm:pb-12">
      <Suspense fallback={<WatchSkeleton />}>
        <Watch params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function WatchSkeleton() {
  return (
    <div aria-hidden>
      <div className="h-7 w-28 animate-pulse rounded-full bg-paper/70" />
      <div className="mt-3 mb-3 h-8 w-2/3 max-w-sm animate-pulse rounded-lg bg-paper/70 sm:mt-4 sm:mb-4 sm:h-9" />
      <PlayerPlaceholder />
    </div>
  );
}

async function Watch({ params, searchParams }: Params) {
  const { kind, id } = await params;
  const sp = await searchParams;
  const mediaKind = kind === "tv" ? "tv" : "movie";
  const season = mediaKind === "tv" && typeof sp.season === "string" ? Number(sp.season) || 1 : mediaKind === "tv" ? 1 : undefined;
  const episode = mediaKind === "tv" && typeof sp.episode === "string" ? Number(sp.episode) || 1 : mediaKind === "tv" ? 1 : undefined;

  const [details, resolvedServers] = await Promise.all([
    (mediaKind === "tv" ? getTv(id) : getMovie(id)).catch(() => null),
    resolveManifests(mediaKind, id, season, episode),
  ]);

  const title = details?.title ?? "Title";
  const label = mediaKind === "tv" && season !== undefined && episode !== undefined ? `S${season} · E${episode}` : null;
  const backHref = `/${mediaKind}/${id}`;

  let prevEpisode: { readonly href: string; readonly label: string } | null = null;
  let nextEpisode: { readonly href: string; readonly label: string } | null = null;
  if (mediaKind === "tv" && season !== undefined && episode !== undefined && details && "seasons" in details) {
    const seasons = details.seasons.filter((s) => s.number > 0 && s.episodes > 0);
    const cur = seasons.find((s) => s.number === season);
    if (episode > 1) {
      prevEpisode = { href: `/watch/tv/${id}?season=${season}&episode=${episode - 1}`, label: `S${season} · E${episode - 1}` };
    } else {
      const prevSeason = [...seasons].reverse().find((s) => s.number < season);
      if (prevSeason) {
        prevEpisode = { href: `/watch/tv/${id}?season=${prevSeason.number}&episode=${prevSeason.episodes}`, label: `S${prevSeason.number} · E${prevSeason.episodes}` };
      }
    }
    if (cur && episode < cur.episodes) {
      nextEpisode = { href: `/watch/tv/${id}?season=${season}&episode=${episode + 1}`, label: `S${season} · E${episode + 1}` };
    } else {
      const nextSeason = seasons.find((s) => s.number > season);
      if (nextSeason) {
        nextEpisode = { href: `/watch/tv/${id}?season=${nextSeason.number}&episode=1`, label: `S${nextSeason.number} · E1` };
      }
    }
  }

  const servers: readonly StreamSource[] = resolvedServers.map((s) => ({
    id: s.id,
    providerId: s.providerId,
    label: s.label,
    kind: "hls",
    manifestUrl: s.url ? buildProxyUrl(s.url, "m", getMediaReferer(), s.cookie ? { cookie: s.cookie } : undefined) : "",
    resolvedAt: s.resolvedAt,
  }));
  const directEmbedUrl = `${getMediaBaseUrl()}/${
    mediaKind === "tv" ? `tv/${id}/${season ?? 1}/${episode ?? 1}` : `movie/${id}`
  }`;
  const hasPlayableStream = servers.some((s) => s.manifestUrl.length > 0);

  return (
    <div>
      <BackLink href={backHref} label={title} />
      <div className="mt-3 mb-3 flex flex-wrap items-center justify-between gap-2 sm:mt-4 sm:mb-4">
        <h1 className="text-xl font-medium tracking-tight sm:text-3xl">
          {title}
          {label && (
            <span className="ml-2 inline-block rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-muted align-middle sm:text-sm">
              {label}
            </span>
          )}
        </h1>
      </div>

      {hasPlayableStream || Boolean(directEmbedUrl) ? (
        <WatchPlayer
          key={label ? `${mediaKind}:${id}:${label}` : `${mediaKind}:${id}`}
          servers={servers}
          directEmbedUrl={directEmbedUrl}
          mediaKind={mediaKind}
          tmdbId={id}
          season={season}
          episode={episode}
          mediaKey={label ? `${mediaKind}:${id}:${label}` : `${mediaKind}:${id}`}
          title={label ? `${title} · ${label}` : title}
          prevEpisode={prevEpisode}
          nextEpisode={nextEpisode}
        />
      ) : (
        <div className="grid aspect-video w-full place-items-center rounded-2xl bg-night p-6 text-center text-white shadow-card sm:rounded-[28px]">
          <div className="flex max-w-md flex-col items-center gap-3">
            <AlertCircle className="size-9 text-amber-400" strokeWidth={1.75} />
            <p className="font-medium">Stream unavailable</p>
            <p className="text-sm text-white/70">Could not resolve an ad-free HLS stream for this title.</p>
          </div>
        </div>
      )}
    </div>
  );
}
