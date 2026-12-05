import Link from "next/link";
import { Play } from "lucide-react";
import { watchHref, type MediaType } from "@/lib/catalog";

export function WatchButton({ type, id, season, episode, label = "Play" }: { type: MediaType; id: number; season?: number; episode?: number; label?: string }) {
  return (
    <Link href={watchHref(type, id, season, episode)} className="group inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-night shadow-lg transition hover:bg-white/90">
      <Play className="icon-pop size-4 fill-current" /> {label}
    </Link>
  );
}
