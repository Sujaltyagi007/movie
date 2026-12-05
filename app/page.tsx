import Link from "next/link";
import Image from "next/image";
import { imageUrl } from "@/lib/catalog";
import { Fragment, Suspense } from "react";
import { GenreBrowse } from "@/components/genre-browse";
import { MediaRow, MediaRowSkeleton } from "@/components/media-row";
import { discoverAnime, getGenres, getList, getTrending } from "@/lib/tmdb";
import { Clapperboard, Compass, Flame, Sparkles, Trophy } from "lucide-react";
import { TrendingBanner, TrendingBannerSkeleton } from "@/components/trending-banner";

const QUICK_LINKS = [
  { href: "/anime", label: "Anime", icon: Clapperboard, hue: 286, spin: false },
  { href: "/sports", label: "Sports", icon: Trophy, hue: 14, spin: false },
  { href: "/sparks", label: "Sparks", icon: Sparkles, hue: 44, spin: false },
  { href: "/categories", label: "Categories", icon: Compass, hue: 198, spin: true },
] as const;

const FALL_PARTICLES = [
  { left: "16%", dur: "4.2s", delay: "-0.4s", drift: "10px", spin: "120deg", size: "size-1.5" },
  { left: "34%", dur: "5.1s", delay: "-2.1s", drift: "-12px", spin: "-150deg", size: "size-2" },
  { left: "52%", dur: "3.8s", delay: "-1.3s", drift: "14px", spin: "90deg", size: "size-1.5" },
  { left: "68%", dur: "4.8s", delay: "-3.0s", drift: "-8px", spin: "180deg", size: "size-2" },
  { left: "82%", dur: "4.0s", delay: "-0.9s", drift: "12px", spin: "-110deg", size: "size-1.5" },
  { left: "91%", dur: "5.4s", delay: "-2.6s", drift: "-14px", spin: "140deg", size: "size-1.5" },
] as const;

export default function Home() {
  return (
    <Fragment>
      <section className="pt-4">
        <h1 className="sr-only">Reelio — discover trending movies and series</h1>
        <Suspense fallback={<TrendingBannerSkeleton />}>
          <TrendingBanner />
        </Suspense>
      </section>

      <Suspense fallback={<QuickLinksRow />}>
        <QuickLinksGrid />
      </Suspense>

      <Suspense fallback={<MediaRowSkeleton />}>
        <TrendingRow />
      </Suspense>
      <Suspense fallback={<MediaRowSkeleton />}>
        <ListRow title="Top rated movies" type="movie" list="top_rated" href="/movies?list=top_rated" />
      </Suspense>
      <Suspense fallback={<MediaRowSkeleton />}>
        <ListRow title="Binge-worthy series" type="tv" list="top_rated" href="/tv?list=top_rated" />
      </Suspense>
      <Suspense fallback={<MediaRowSkeleton />}>
        <AnimeRow />
      </Suspense>
      <Suspense fallback={<MediaRowSkeleton />}>
        <ListRow title="In theaters now" type="movie" list="now_playing" href="/movies?list=now_playing" />
      </Suspense>
      <Suspense fallback={<MediaRowSkeleton />}>
        <ListRow title="New episodes today" type="tv" list="airing_today" href="/tv?list=airing_today" />
      </Suspense>
      <Suspense fallback={<MediaRowSkeleton />}>
        <ListRow title="Coming soon" type="movie" list="upcoming" href="/movies?list=upcoming" />
      </Suspense>
      <Suspense fallback={null}>
        <GenreBrowseRow />
      </Suspense>
    </Fragment>
  );
}

async function TrendingRow() {
  const items = await getTrending("all", "week");
  return <MediaRow title="Trending this week" items={items} showType icon={<Flame className="size-5 shrink-0 text-orange-500" />} />;
}

async function ListRow({ title, type, list, href }: { title: string; type: "movie" | "tv"; list: string; href: string }) {
  const { items } = await getList(type, list as never);
  return <MediaRow title={title} items={items} href={href} />;
}

async function AnimeRow() {
  const { items } = await discoverAnime(1);
  return <MediaRow title="Anime to watch" items={items} href="/anime" icon={<Clapperboard className="size-5 shrink-0 text-violet-500" />} />;
}

async function GenreBrowseRow() {
  const [movieGenres, tvGenres] = await Promise.all([getGenres("movie"), getGenres("tv")]);
  return <GenreBrowse movieGenres={movieGenres} tvGenres={tvGenres} />;
}

async function QuickLinksGrid() {
  const [anime, trending] = await Promise.all([
    discoverAnime(1).catch(() => null),
    getTrending("movie", "week").catch(() => []),
  ]);
  const categoriesPick = trending.find((m) => m.backdropPath) ?? null;
  const backdrops = [
    imageUrl(anime?.items[0]?.backdropPath ?? anime?.items[0]?.posterPath ?? null, "w780"),
    null,
    null,
    imageUrl(categoriesPick?.backdropPath ?? null, "w780"),
  ];
  return <QuickLinksRow backdrops={backdrops} />;
}

function QuickLinksRow({ backdrops = [] }: { backdrops?: (string | null)[] }) {
  return (
    <nav aria-label="Quick links" className="mt-8 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
      {QUICK_LINKS.map(({ href, label, icon: Icon, hue, spin }, idx) => {
        const bg = backdrops[idx];
        return (
          <Link key={href} href={href} style={{ "--hue": hue } as React.CSSProperties} className="group relative flex items-center gap-3 overflow-hidden rounded-2xl bg-paper/85 p-3.5 shadow-card ring-1 ring-ink/8 backdrop-blur transition duration-200 hover:-translate-y-0.5 hover:bg-paper hover:shadow-lg hover:ring-[hsl(var(--hue)_75%_55%/0.5)] active:scale-[0.98]"  >
            {bg ? (
              <Image src={bg} alt="" fill sizes="(max-width: 640px) 50vw, 25vw" className="object-cover opacity-55 transition duration-500 group-hover:scale-110 group-hover:opacity-75 dark:opacity-35 dark:group-hover:opacity-50" />
            ) : (
              <span aria-hidden className="pointer-events-none absolute inset-0 opacity-70 transition duration-500 group-hover:opacity-100 dark:opacity-50" style={{ background: "radial-gradient(60% 75% at 15% 15%, hsl(var(--hue) 85% 60% / 0.35), transparent 70%), radial-gradient(55% 70% at 90% 85%, hsl(var(--hue) 85% 50% / 0.28), transparent 70%)" }} />
            )}
            <span aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-r from-paper/85 via-paper/55 to-transparent dark:from-paper/90 dark:via-paper/70 dark:to-paper/35" />
            <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
              {FALL_PARTICLES.map((p, pIdx) => (
                <span key={pIdx} style={{ left: p.left, "--fall-dur": p.dur, "--fall-delay": p.delay, "--drift": p.drift, "--spin": p.spin, } as React.CSSProperties} className={`free-fall-item absolute -top-2 rounded-full bg-[hsl(var(--hue)_75%_44%/0.7)] dark:bg-[hsl(var(--hue)_90%_72%/0.65)] ${p.size}`} />
              ))}
            </span>
            <span aria-hidden className="pointer-events-none absolute -right-5 -top-5 size-16 rounded-full bg-[hsl(var(--hue)_80%_55%/0.12)] transition duration-300 group-hover:scale-150 group-hover:bg-[hsl(var(--hue)_80%_55%/0.22)]" />
            <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-[hsl(var(--hue)_80%_52%/0.16)] text-[hsl(var(--hue)_65%_42%)] transition duration-200 group-hover:scale-110 dark:bg-[hsl(var(--hue)_80%_60%/0.24)] dark:text-[hsl(var(--hue)_85%_72%)]">
              <Icon className={`size-5 ${spin ? "animate-icon-spin-slow" : "animate-icon-float"}`} strokeWidth={1.9} />
            </span>
            <span className="relative text-sm font-medium text-ink sm:text-[15px]">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
