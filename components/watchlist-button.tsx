"use client";
import { Bookmark } from "lucide-react";
import type { Media } from "@/lib/catalog";
import { useEffect, useState } from "react";
import { isInWatchlist, subscribeWatchlist, toggleWatchlist } from "@/lib/watchlist";

export function WatchlistButton({ item, variant = "glass" }: { item: Media; variant?: "glass" | "solid" }) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(isInWatchlist(item));
    return subscribeWatchlist(() => setSaved(isInWatchlist(item)));
  }, [item.id, item.mediaType]);

  const base = "inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium shadow-lg transition touch:py-3";
  const glass = "bg-white/12 text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20";
  const solid = "bg-paper text-ink shadow-card hover:bg-paper/80";

  return (
    <button type="button" onClick={() => setSaved(toggleWatchlist(item))} aria-pressed={saved} className={`group ${base} ${variant === "glass" ? glass : solid}`}>
      <Bookmark className={`icon-pop size-4 ${saved ? "fill-current" : ""}`} />
      {saved ? "In My Space" : "Add to My Space"}
    </button>
  );
}
