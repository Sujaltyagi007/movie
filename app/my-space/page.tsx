"use client";
import { Bookmark } from "lucide-react";
import { useEffect, useState } from "react";
import { MediaGrid } from "@/components/media-grid";
import { getWatchlist, subscribeWatchlist } from "@/lib/watchlist";

export default function MySpacePage() {
  const [items, setItems] = useState<ReturnType<typeof getWatchlist>>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const load = () => setItems(getWatchlist());
    load();
    setReady(true);
    return subscribeWatchlist(load);
  }, []);

  return (
    <div className="pt-6 sm:pt-4">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">My Space</h1>
      <p className="mt-1.5 text-muted">Titles you've saved, kept on this device.</p>
      <section className="mt-7 sm:mt-8">
        {!ready ? null : items.length === 0 ? (
          <div className="grid place-items-center rounded-3xl border border-dashed border-ink/15 bg-paper/50 px-6 py-16 text-center">
            <Bookmark className="size-8 text-muted" strokeWidth={1.5} />
            <p className="mt-3 font-medium">Nothing saved yet</p>
            <p className="mt-1 text-sm text-muted">Tap "Add to My Space" on any title to keep it here.</p>
          </div>
        ) : (
          <MediaGrid items={items} showType emptyHint="Nothing saved yet." />
        )}
      </section>
    </div>
  );
}
