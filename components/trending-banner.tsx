import { imageUrl, releaseYear } from "@/lib/catalog";
import { getBannerExtras, getGenreNames, getTrending } from "@/lib/tmdb";
import { BannerCarousel, type BannerSlide } from "@/components/banner-carousel";

const SLIDE_COUNT = 6;

export async function TrendingBanner() {
  const [trending, genreNames] = await Promise.all([getTrending("all", "day"), getGenreNames()]);
  const picks = trending.filter((m) => m.backdropPath).slice(0, SLIDE_COUNT);
  if (picks.length === 0) return null;

  const extras = await Promise.all(picks.map((m) => getBannerExtras(m.mediaType, m.id)));

  const slides: BannerSlide[] = picks.map((m, i) => {
    const extra = extras[i];
    const backdrop = imageUrl(m.backdropPath, "original");
    const thumb = imageUrl(m.backdropPath, "w780");
    const logo = extra.logo ? imageUrl(extra.logo.path, "w500") : null;
    return {
      id: m.id,
      mediaType: m.mediaType,
      title: m.title,
      overview: m.overview,
      backdrop: backdrop ?? "",
      thumb: thumb ?? backdrop ?? "",
      logo: logo && extra.logo ? { src: logo, width: extra.logo.width, height: extra.logo.height } : null,
      year: releaseYear(m.date),
      rating: m.rating,
      runtime: extra.runtime,
      genres: extra.genres.length ? extra.genres : m.genreIds.map((id) => genreNames[id]).filter(Boolean),
      trailerKey: extra.trailerKey,
    };
  });

  return <BannerCarousel slides={slides} />;
}

export function TrendingBannerSkeleton() {
  return <div aria-hidden className="h-140 animate-pulse rounded-[28px] bg-paper/70 sm:h-150 lg:h-[min(680px,78vh)]" />;
}
