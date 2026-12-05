import type { Metadata } from "next";
import { Trophy } from "lucide-react";

export const metadata: Metadata = { title: "Sports" };

export default function SportsPage() {
  return (
    <div className="pt-6 sm:pt-4">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Sports</h1>
      <p className="mt-1.5 text-muted">Live matches and scores.</p>
      <div className="mt-8 grid place-items-center rounded-3xl border border-dashed border-ink/15 bg-paper/50 px-6 py-20 text-center">
        <Trophy className="size-9 text-muted" strokeWidth={1.5} />
        <p className="mt-4 font-medium">Not wired up yet</p>
        <p className="mt-1.5 max-w-sm text-sm text-muted">
          Live sports (fixtures, scores, streams) need a real sports-data and streaming provider — TMDB only has
          movies and TV metadata, nothing live. This page has no backend to call until a provider is chosen.
        </p>
      </div>
    </div>
  );
}
