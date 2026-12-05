import Link from "next/link";
import type { Metadata } from "next";
import { Fragment, Suspense } from "react";
import { getTopProviders } from "@/lib/tmdb";
import { Layers, Search } from "lucide-react";
import { MediaGridSkeleton } from "@/components/media-grid";
import { InfiniteMediaGrid } from "@/components/infinite-media-grid";
import { MobileSearch, MobileSearchField } from "@/components/header-search";
import { clampPage, feedQuery, getSearchFirstPage, searchFeed } from "@/lib/feed";

export const metadata: Metadata = { title: "Search" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <div className="pt-6 sm:pt-4">
      <div className="mb-6 max-w-xl">
        <Suspense fallback={<MobileSearchField />}>
          <MobileSearch />
        </Suspense>
      </div>
      <Suspense fallback={<MediaGridSkeleton />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

async function Results({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const query = str(sp.q) ?? "";
  const feed = searchFeed(query, str(sp.provider));

  if (!feed) {
    return (
      <div className="grid place-items-center py-24 text-center">
        <Search className="size-10 text-muted" strokeWidth={1.5} />
        <h1 className="mt-4 text-2xl font-medium tracking-tight">Search movies & TV shows</h1>
        <p className="mt-2 text-muted">Use the search box at the top to find any title.</p>
      </div>
    );
  }

  const page = clampPage(str(sp.page));
  const [{ result, providers: providerMap }, topProviders] = await Promise.all([
    getSearchFirstPage(feed as Extract<typeof feed, { kind: "search" }>, page),
    getTopProviders(10),
  ]);

  const chip = "flex items-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition touch:min-h-11";
  const chipActive = "bg-ink text-paper shadow-md";
  const chipIdle = "bg-paper/70 text-ink/75 ring-1 ring-ink/8 hover:bg-paper hover:text-ink";

  return (
    <Fragment>
      <h1 className="sr-only">Search results for {query}</h1>
      <nav aria-label="Filter by platform" className="mb-7">
        <p className="mb-2.5 text-xs font-medium uppercase tracking-widest text-muted">Streaming on</p>
        <ul className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          <li className="shrink-0">
            <Link href={`/search?q=${encodeURIComponent(query)}`} aria-current={!feed.provider ? "page" : undefined} className={`${chip} px-4 py-2 ${!feed.provider ? chipActive : chipIdle}`}>
              <Layers className="size-4" /> All platforms
            </Link>
          </li>
          {topProviders.map((p) => (
            <li key={p.id} className="shrink-0">
              <Link href={`/search?q=${encodeURIComponent(query)}&provider=${p.id}`} aria-current={feed.provider === p.id ? "page" : undefined} className={`${chip} px-4 py-2 ${feed.provider === p.id ? chipActive : chipIdle}`}>
                {p.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <InfiniteMediaGrid feedQuery={feedQuery(feed)} showType initialItems={result.items} initialPage={page} totalPages={result.totalPages} initialProviders={providerMap} emptyHint="Try a different title, or browse a category instead." />
    </Fragment>
  );
}
