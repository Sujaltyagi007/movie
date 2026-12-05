import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";
import { MediaRow } from "@/components/media-row";
import { CalendarClock, Clock } from "lucide-react";
import { getMovie, getPrerenderIds } from "@/lib/tmdb";
import { formatRuntime, releaseYear } from "@/lib/catalog";
import { BackLink, CastRow, DetailHero, DetailSkeleton, Fact, Overview, WatchProviders } from "@/components/detail";

const PRERENDER_COUNT = 30;

export function generateStaticParams() {
  return getPrerenderIds("movie", PRERENDER_COUNT);
}

export async function generateMetadata({ params }: PageProps<"/movie/[id]">): Promise<Metadata> {
  const movie = await getMovie((await params).id);
  return movie ? { title: movie.title, description: movie.overview } : { title: "Movie not found" };
}

export default function MoviePage({ params }: PageProps<"/movie/[id]">) {
  return (
    <div className="w-full pt-2">
      <BackLink href="/movies" label="All movies" />
      <Suspense fallback={<DetailSkeleton />}>
        <MovieDetail params={params} />
      </Suspense>
    </div>
  );
}

async function MovieDetail({ params }: Pick<PageProps<"/movie/[id]">, "params">) {
  const movie = await getMovie((await params).id);
  if (!movie) notFound();

  const runtime = formatRuntime(movie.runtime);

  const facts = [
    <Fact key="year" icon={<CalendarClock className="size-4" strokeWidth={1.75} />}>
      {releaseYear(movie.date)}
    </Fact>,
    runtime && (
      <Fact key="runtime" icon={<Clock className="size-4" strokeWidth={1.75} />}>
        {runtime}
      </Fact>
    ),
  ];

  return (
    <Fragment>
      <DetailHero details={movie} facts={facts} />
      <Overview text={movie.overview} />
      <WatchProviders watch={movie.watch} title={movie.title} originalLanguage={movie.originalLanguage} />
      <CastRow cast={movie.cast} />
      <MediaRow title="More like this" items={movie.related} />
    </Fragment>
  );
}
