"use client";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { usePathname, useSearchParams } from "next/navigation";
import { activeNavKey, PendingDot, type DestinationKey } from "@/components/nav-links";
import { Bookmark, Clapperboard, Compass, Film, House, Search, Sparkles, Trophy, Tv, type LucideIcon } from "lucide-react";

type Destination = { key: DestinationKey; href: string; label: string; shortLabel?: string; icon: LucideIcon };

export const DESTINATIONS: Destination[] = [
  { key: "home", href: "/", label: "Home", icon: House },
  { key: "search", href: "/search", label: "Search", icon: Search },
  { key: "tv", href: "/tv", label: "TV Shows", shortLabel: "TV", icon: Tv },
  { key: "anime", href: "/anime", label: "Anime", icon: Clapperboard },
  { key: "movies", href: "/movies", label: "Movies", icon: Film },
  { key: "sports", href: "/sports", label: "Sports", icon: Trophy },
  { key: "sparks", href: "/sparks", label: "Sparks", icon: Sparkles },
  { key: "categories", href: "/categories", label: "Categories", icon: Compass },
  { key: "my-space", href: "/my-space", label: "My Space", shortLabel: "Space", icon: Bookmark },
];

export function Rail() {
  const pathname = usePathname();
  const params = useSearchParams();
  return <RailView activeKey={activeNavKey(pathname, params.get("list"))} />;
}

export function RailView({ activeKey }: { activeKey?: DestinationKey }) {
  return (
    <nav aria-label="Primary" className="hidden w-11 shrink-0 md:block">
      <div className="sticky top-4 flex h-[calc(100dvh-3.5rem)] min-h-max flex-col items-center justify-between gap-4 py-2.5">
        <ul className="flex flex-col items-center gap-2.5">
          {DESTINATIONS.map(({ key, href, label, icon: Icon }) => {
            const active = key === activeKey;
            return (
              <li key={key} className="group relative">
                <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} className={active ? "relative grid size-10 place-items-center rounded-full bg-ink text-paper shadow-md transition hover:bg-ink-soft" : "relative grid size-10 place-items-center rounded-full border border-paper bg-paper/80 text-ink/70 shadow-sm transition hover:bg-paper hover:text-ink"}>
                  <Icon className="icon-pop size-4.5" strokeWidth={active ? 2 : 1.75} />
                  <PendingDot />
                </Link>
                <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-20 ml-3 -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1 text-xs text-paper opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:opacity-100">
                  {label}
                </span>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col items-center gap-2.5">
          <ThemeToggle />
          <Link href="/" aria-label="Reelio home" className="flex size-10 items-center justify-center transition-transform hover:scale-105">
            <img src="/Flickra.svg" alt="Reelio" className="size-8 object-contain object-center transition-[filter] dark:invert dark:brightness-110 dark:contrast-110" />
          </Link>
        </div>
      </div>
    </nav>
  );
}
