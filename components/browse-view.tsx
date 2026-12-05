import Link from "next/link";
import { Fragment, Suspense } from "react";
import { LISTS, type MediaType } from "@/lib/catalog";
import { MediaGridSkeleton } from "@/components/media-grid";
import { getGenres, getProviders, REGION } from "@/lib/tmdb";
import { InfiniteMediaGrid } from "@/components/infinite-media-grid";
import { BrowseFilters, type FilterOption } from "@/components/browse-filters";
import { browseFeed, clampPage, feedQuery, getFeedPage, type Feed } from "@/lib/feed";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const COPY = {
  movie: { heading: "Movies", blurb: "Blockbusters, hidden gems and everything in between." },
  tv: { heading: "TV Shows", blurb: "Series to binge, new episodes and all-time classics." },
} as const;

export function BrowseView({ type, searchParams }: { type: MediaType; searchParams: SearchParams }) {
  return (
    <div className="pt-6 sm:pt-4">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">{COPY[type].heading}</h1>
      <p className="mt-1.5 text-muted">{COPY[type].blurb}</p>
      <Suspense fallback={<MediaGridSkeleton />}>
        <Browse type={type} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const basePath = (type: MediaType) => (type === "movie" ? "/movies" : "/tv");

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

function hrefFor(type: MediaType, params: { genre?: number | null; provider?: number | null }) {
  const qs = new URLSearchParams();
  if (params.genre) qs.set("genre", String(params.genre));
  if (params.provider) qs.set("provider", String(params.provider));
  const s = qs.toString();
  return `${basePath(type)}${s ? `?${s}` : ""}`;
}

async function Browse({ type, searchParams }: { type: MediaType; searchParams: SearchParams }) {
  const sp = await searchParams;
  const lists = LISTS[type] as Record<string, { label: string; title: string }>;

  const feed = browseFeed(type, { list: str(sp.list), genre: str(sp.genre), provider: str(sp.provider) }) as Extract<Feed, { kind: "browse" }>;
  const page = clampPage(str(sp.page));

  const [genres, providers, result] = await Promise.all([
    getGenres(type),
    getProviders(type, 20),
    getFeedPage(feed, page),
  ]);

  const title = feed.list
    ? lists[feed.list]?.title ?? "Results"
    : feed.genre
      ? genres.find((g) => g.id === feed.genre)?.name ?? "Results"
      : feed.provider
        ? providers.find((p) => p.id === feed.provider)?.name ?? "Results"
        : "Results";

  const chip = "rounded-full px-3 py-1.5 text-xs font-medium transition sm:px-4 sm:py-2 sm:text-sm";
  const chipIdle = "bg-paper/70 text-ink/70 ring-1 ring-ink/5 hover:bg-paper hover:text-ink";
  const chipActive = "bg-ink text-paper shadow-md";
  const listActive = (key: string) => !feed.genre && !feed.provider && (feed.list ?? "popular") === key;

  const genreOptions: FilterOption[] = genres.map((g) => ({
    id: g.id,
    name: g.name,
    active: feed.genre === g.id,
    href: feed.genre === g.id ? hrefFor(type, { provider: feed.provider }) : hrefFor(type, { genre: g.id, provider: feed.provider }),
  }));

  const providerOptions: FilterOption[] = providers.map((p) => ({
    id: p.id,
    name: p.name,
    logoPath: p.logoPath,
    active: feed.provider === p.id,
    href: feed.provider === p.id ? hrefFor(type, { genre: feed.genre }) : hrefFor(type, { genre: feed.genre, provider: p.id }),
  }));

  return (
    <Fragment>
      <nav aria-label="Lists" className="mt-5 flex flex-wrap gap-1.5 sm:mt-6 sm:gap-2">
        {Object.entries(lists).map(([key, meta]) => (
          <Link key={key} href={key === "popular" ? basePath(type) : `${basePath(type)}?list=${key}`} aria-current={listActive(key) ? "page" : undefined} className={`${chip} ${listActive(key) ? chipActive : chipIdle}`}>
            {meta.label}
          </Link>
        ))}
      </nav>
      <BrowseFilters region={REGION} providers={providerOptions} genres={genreOptions} clearHref={basePath(type)} />
      <section className="mt-7 sm:mt-8">
        <InfiniteMediaGrid feedQuery={feedQuery(feed)} title={title} initialItems={result.items} initialPage={page} totalPages={result.totalPages} emptyHint="Try another genre or platform." />
      </section>
    </Fragment>
  );
}
