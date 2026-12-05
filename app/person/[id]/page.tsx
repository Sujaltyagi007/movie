import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { Fragment, Suspense } from "react";
import { notFound } from "next/navigation";
import { imageUrl } from "@/lib/catalog";
import { getPerson } from "@/lib/tmdb";
import { MediaRow } from "@/components/media-row";
import { BackButton } from "@/components/back-button";
import { DetailSkeleton } from "@/components/detail";
import { CalendarHeart, ExternalLink, MapPin, UserRound } from "lucide-react";

export async function generateMetadata({ params }: PageProps<"/person/[id]">): Promise<Metadata> {
  const person = await getPerson(Number((await params).id));
  return person ? { title: person.name, description: person.biography.slice(0, 160) } : { title: "Person not found" };
}

export default function PersonPage({ params }: PageProps<"/person/[id]">) {
  return (
    <div className="w-full pt-2">
      <BackButton fallbackHref="/" label="Back" />
      <Suspense fallback={<DetailSkeleton />}>
        <PersonDetail params={params} />
      </Suspense>
    </div>
  );
}

async function PersonDetail({ params }: Pick<PageProps<"/person/[id]">, "params">) {
  const person = await getPerson(Number((await params).id));
  if (!person) notFound();

  const photo = imageUrl(person.profilePath, "w500");

  return (
    <Fragment>
      <section className="animate-rise mt-3 flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-7">
        <div className="relative aspect-2/3 w-36 shrink-0 overflow-hidden rounded-2xl bg-ink/5 shadow-card ring-1 ring-ink/5 sm:w-52">
          {photo ? (
            <Image src={photo} alt={person.name} fill sizes="(min-width: 640px) 208px, 144px" className="object-cover" />
          ) : (
            <UserRound className="absolute inset-0 m-auto size-12 text-muted" strokeWidth={1.5} />
          )}
        </div>

        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{person.name}</h1>
          {person.knownForDepartment && <p className="mt-1 text-sm text-muted">{person.knownForDepartment}</p>}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink/75">
            {person.birthday && (
              <span className="flex items-center gap-1.5">
                <CalendarHeart className="size-4" strokeWidth={1.75} />
                {formatDate(person.birthday)}
                {person.deathday && <> – {formatDate(person.deathday)}</>}
              </span>
            )}
            {person.placeOfBirth && (
              <span className="flex items-center gap-1.5">
                <MapPin className="size-4" strokeWidth={1.75} />
                {person.placeOfBirth}
              </span>
            )}
          </div>

          {(person.imdbId || person.homepage) && (
            <div className="mt-4 flex flex-wrap gap-2.5">
              {person.imdbId && (
                <Link href={`${(process.env.NEXT_PUBLIC_IMDB_BASE || "").replace(/\/+$/, "")}/name/${person.imdbId}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-paper px-4 py-2 text-sm font-medium shadow-card ring-1 ring-ink/5 transition hover:-translate-y-0.5 hover:shadow-lg">
                  IMDb <ExternalLink className="size-3.5" />
                </Link>
              )}
              {person.homepage && (
                <Link href={person.homepage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-paper px-4 py-2 text-sm font-medium shadow-card ring-1 ring-ink/5 transition hover:-translate-y-0.5 hover:shadow-lg">
                  Website <ExternalLink className="size-3.5" />
                </Link>
              )}
            </div>
          )}

          {person.biography && (
            <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-ink/80 sm:text-base">{person.biography}</p>
          )}
        </div>
      </section>

      <MediaRow title="Known for" items={person.knownFor} />
    </Fragment>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}
