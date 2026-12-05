import Link from "next/link";
import Image from "next/image";
import { CastLink } from "@/components/cast-link";
import { serviceLink } from "@/lib/services";
import { Fragment, type ReactNode } from "react";
import { languageLabel } from "@/lib/media-language";
import { imageUrl, releaseYear } from "@/lib/catalog";
import { WatchlistButton } from "@/components/watchlist-button";
import { HeroStage, TrailerButton, WatchButton } from "@/components/player";
import { ArrowLeft, ExternalLink, Languages, Star, UserRound } from "lucide-react";
import { REGION, type CastMember, type Details, type Provider, type Season, type WatchOptions } from "@/lib/tmdb";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-sm text-muted transition hover:bg-paper/70 hover:text-ink active:scale-95">
      <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" /> {label}
    </Link>
  );
}

export function DetailHero({ details, facts, children, actions }: { details: Details; facts: ReactNode[]; children?: ReactNode; actions?: ReactNode; }) {
  const backdrop = imageUrl(details.backdropPath, "w1280");
  const poster = imageUrl(details.posterPath, "w500");
  return (
    <HeroStage title={details.title}>
      <section className="group/hero animate-rise relative mt-3 overflow-hidden rounded-[24px] bg-night text-white shadow-card">
        {backdrop && (<Image src={backdrop} alt="" fill priority sizes="(min-width: 1152px) 1152px, 100vw" className="object-cover object-[center_20%] opacity-75 transition-transform duration-700 group-hover/hero:scale-[1.015]" />)}
        <div className="absolute inset-0 bg-linear-to-t from-night via-night/70 to-night/10" />
        <div className="absolute inset-0 bg-linear-to-r from-night/80 to-transparent" />
        <div className="relative flex min-h-96 flex-col justify-end gap-5 p-5 sm:min-h-108 sm:flex-row sm:items-end sm:justify-start sm:gap-6 sm:p-8">
          {poster && (<Image src={poster} alt={`${details.title} poster`} width={200} height={300} className="w-28 shrink-0 rounded-2xl shadow-2xl ring-1 ring-white/20 transition-transform duration-300 hover:scale-[1.03] sm:w-44" />)}
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/75">
              {details.rating > 0 && (
                <span className="flex items-center gap-1.5 font-medium text-white">
                  <Star className="size-4 fill-amber-400 text-amber-400" />
                  {details.rating.toFixed(1)}
                </span>
              )}
              {facts}
            </div>
            <h1 className="mt-2.5 text-3xl font-medium leading-tight tracking-tight sm:text-4xl">{details.title}</h1>
            {details.tagline && <p className="mt-2 text-sm sm:text-base text-white/70">{details.tagline}</p>}
            {details.genres.length > 0 && (
              <ul className="mt-3.5 flex flex-wrap gap-2">
                {details.genres.map((g) => (
                  <li key={g.id}>
                    <Link href={`/${details.mediaType === "movie" ? "movies" : "tv"}?genre=${g.id}`} className="block rounded-full bg-white/12 px-3 py-1 text-xs backdrop-blur transition hover:scale-105 hover:bg-white/25 active:scale-95">
                      {g.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {children}
            {actions ?? <DetailActions details={details} />}
          </div>
        </div>
      </section>
    </HeroStage>
  );
}

export function HeroActions({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center gap-3 phone:flex-col phone:items-stretch phone:*:justify-center phone:*:py-2.5">{children}</div>;
}

export function DetailActions({ details }: { details: Details }) {
  const media = {
    id: details.id, mediaType: details.mediaType, title: details.title, overview: details.overview,
    rating: details.rating, date: details.date, genreIds: details.genres.map((g) => g.id),
    posterPath: details.posterPath, backdropPath: details.backdropPath,
  };
  return (
    <HeroActions>
      <WatchButton type={details.mediaType} id={details.id} />
      {details.trailerKey && <TrailerButton videoKey={details.trailerKey} trailers={details.trailers} title={details.title} />}
      <WatchlistButton item={media} />
    </HeroActions>
  );
}

export function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      {icon}
      {children}
    </span>
  );
}

export function Overview({ text }: { text: string }) {
  if (!text) return null;
  return (
    <section className="mt-8 max-w-7xl">
      <h2 className="text-xl font-medium tracking-tight">Storyline</h2>
      <p className="mt-2.5 text-[15px] sm:text-base leading-relaxed text-ink/80">{text}</p>
    </section>
  );
}

function ProviderLogos({ label, providers, title, fallback }: { label: string; providers: Provider[]; title: string; fallback: string | null }) {
  if (!providers.length) return null;
  return (
    <div>
      <p className="mb-2 text-xs font-medium uppercase tracking-widest text-muted">{label}</p>
      <ul className="flex flex-wrap gap-2.5 phone:grid phone:grid-cols-2">
        {providers.map((p) => {
          const logo = imageUrl(p.logoPath, "w92");
          const href = serviceLink(p.name, title, fallback);
          const content = (
            <Fragment>
              {logo && <Image src={logo} alt="" width={36} height={36} className="size-9 shrink-0 rounded-xl" />}
              <span className="min-w-0 truncate text-sm font-medium">{p.name}</span>
              {href && <ExternalLink className="size-3.5 shrink-0 text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink" />}
            </Fragment>
          );
          return (
            <li key={p.id} className="min-w-0">
              {href ? (
                <a href={href} target="_blank" rel="noreferrer" title={`Open “${title}” on ${p.name}`}
                  className="group flex items-center gap-2 rounded-2xl bg-paper p-1.5 pr-3.5 shadow-card ring-1 ring-ink/5 transition duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-ink/15 active:scale-[0.97] touch:min-h-12">
                  {content}
                </a>
              ) : (
                <span title={p.name} className="flex items-center gap-2 rounded-2xl bg-paper p-1.5 pr-3.5 shadow-card ring-1 ring-ink/5">{content}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function WatchProviders({ watch, title, originalLanguage = "" }: { watch: WatchOptions | null; title: string; originalLanguage?: string }) {
  if (!watch) return null;
  return (
    <section id="where-to-watch" className="mt-8 scroll-mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-medium tracking-tight">Where to watch</h2>
        {watch.link && (
          <a href={watch.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-muted transition hover:text-ink">
            All options in {REGION} <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>

      <div className="mt-4 flex items-start gap-3 rounded-2xl bg-accent/8 p-4 ring-1 ring-accent/15">
        <Languages className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="text-sm">
          <p className="font-medium text-ink">Watch in your language</p>
          <p className="mt-0.5 text-muted">
            Open the title on a service below, then choose <span className="font-medium text-ink/80">Audio &amp; Subtitles</span> in its player — most services offer dubbed audio and subtitles in several languages.
            {originalLanguage && <> Original audio: <span className="font-medium text-ink/80">{languageLabel(originalLanguage)}</span>.</>}
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-5">
        <ProviderLogos label="Stream" providers={watch.stream} title={title} fallback={watch.link} />
        <ProviderLogos label="Rent" providers={watch.rent} title={title} fallback={watch.link} />
        <ProviderLogos label="Buy" providers={watch.buy} title={title} fallback={watch.link} />
      </div>
      <p className="mt-4 text-xs text-muted">Availability data provided by JustWatch.</p>
    </section>
  );
}

export function CastRow({ cast }: { cast: CastMember[] }) {
  if (!cast.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-medium tracking-tight">Top cast</h2>
      <ul className="no-scrollbar -mx-4 mt-3.5 flex gap-3 overflow-x-auto px-4 pb-2 sm:-mx-1 sm:px-1">
        {cast.map((person) => {
          const photo = imageUrl(person.profile_path, "w185");
          return (
            <li key={person.id} className="shrink-0">
              <CastLink id={person.id} className="group block w-32 rounded-2xl bg-paper p-2.5 shadow-card ring-1 ring-ink/5 transition duration-200 hover:-translate-y-1 hover:shadow-lg hover:ring-ink/15 sm:w-36 sm:p-2">
                <div className="relative aspect-2/3 overflow-hidden rounded-xl bg-ink/5">
                  {photo ? (
                    <Image src={photo} alt={person.name} fill sizes="144px" className="object-cover transition-transform duration-300 group-hover:scale-105" />
                  ) : (
                    <UserRound className="absolute inset-0 m-auto size-8 text-muted transition-transform duration-300 group-hover:scale-110" strokeWidth={1.5} />
                  )}
                </div>
                <p className="mt-2.5 truncate text-sm font-medium">{person.name}</p>
                <p className="truncate text-xs text-muted">{person.character || "—"}</p>
              </CastLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SeasonsRow({ seasons }: { seasons: Season[] }) {
  if (!seasons.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-medium tracking-tight"> Seasons <span className="text-muted">· {seasons.filter((s) => s.number > 0).length}</span> </h2>
      <ul className="no-scrollbar -mx-4 mt-3.5 flex gap-3.5 overflow-x-auto px-4 pb-2 sm:-mx-1 sm:px-1">
        {seasons.map((s) => {
          const poster = imageUrl(s.posterPath, "w185");
          return (
            <li key={s.id} className="group w-32 shrink-0 sm:w-36">
              <div className="relative aspect-2/3 overflow-hidden rounded-2xl bg-paper shadow-card ring-1 ring-ink/5 transition duration-200 group-hover:-translate-y-1 group-hover:shadow-lg group-hover:ring-ink/15">
                {poster ? (
                  <Image src={poster} alt={s.name} fill sizes="144px" className="object-cover transition-transform duration-300 group-hover:scale-105" />
                ) : (
                  <span className="grid h-full place-items-center px-3 text-center text-sm font-medium text-muted">{s.name}</span>
                )}
              </div>
              <p className="mt-2.5 truncate text-sm font-medium">{s.name}</p>
              <p className="text-xs text-muted"> {s.episodes} episode{s.episodes === 1 ? "" : "s"} · {releaseYear(s.date)} </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function DetailSkeleton() {
  return (
    <div aria-hidden>
      <div className="mt-3 h-96 sm:h-108 animate-pulse rounded-[24px] bg-paper/70" />
      <div className="mt-8 h-6 w-40 animate-pulse rounded-lg bg-paper/70" />
      <div className="mt-3 h-24 max-w-3xl animate-pulse rounded-xl bg-paper/70" />
    </div>
  );
}
