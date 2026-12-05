import type { Metadata } from "next";
import { Suspense } from "react";
import { clampPage } from "@/lib/feed";
import { discoverAnime } from "@/lib/tmdb";
import { MediaGridSkeleton } from "@/components/media-grid";
import { InfiniteMediaGrid } from "@/components/infinite-media-grid";

export const metadata: Metadata = {
  title: "Anime",
  description: "Popular anime series from Japan.",
};

export default function AnimePage({ searchParams }: PageProps<"/anime">) {
  return (
    <div className="pt-6 sm:pt-4">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Anime</h1>
      <p className="mt-1.5 text-muted">Popular series straight from Japan.</p>
      <section className="mt-7 sm:mt-8">
        <Suspense fallback={<MediaGridSkeleton />}>
          <Anime searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}

async function Anime({ searchParams }: Pick<PageProps<"/anime">, "searchParams">) {
  const sp = await searchParams;
  const page = clampPage(typeof sp.page === "string" ? sp.page : null);
  const result = await discoverAnime(page);
  return (
    <InfiniteMediaGrid feedQuery="tag=anime" initialItems={result.items}
      initialPage={page} totalPages={result.totalPages}
      emptyHint="Nothing to show right now."
    />
  );
}
