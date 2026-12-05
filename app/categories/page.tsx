import type { Metadata } from "next";
import { Suspense } from "react";
import { getGenres } from "@/lib/tmdb";
import { GenreBrowse } from "@/components/genre-browse";

export const metadata: Metadata = {
  title: "Categories",
  description: "Browse movies and TV shows by genre.",
};

export default function CategoriesPage() {
  return (
    <div className="pt-6 sm:pt-4">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Categories</h1>
      <p className="mt-1.5 text-muted">Pick a genre to start exploring.</p>
      <Suspense fallback={null}>
        <Categories />
      </Suspense>
    </div>
  );
}

async function Categories() {
  const [movieGenres, tvGenres] = await Promise.all([getGenres("movie"), getGenres("tv")]);
  return <GenreBrowse movieGenres={movieGenres} tvGenres={tvGenres} />;
}
