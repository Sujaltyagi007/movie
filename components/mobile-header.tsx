"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Search, X } from "lucide-react";
import { Loader } from "@/components/loader";
import { ThemeToggle } from "@/components/theme-toggle";
import { activeNavKey, NAV_ITEMS, PendingDot } from "@/components/nav-links";

export function MobileHeaderView() {
  return (
    <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/80 px-4 py-2 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur-xl md:hidden">
      <div className="flex h-12 items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5">
          <img src="/Flickra.svg" alt="" className="size-8 object-contain dark:invert dark:brightness-110 dark:contrast-110" />
          <span className="text-lg font-semibold tracking-tight text-ink">Reelio</span>
        </Link>
        <ThemeToggle />
      </div>
    </header>
  );
}

export function MobileHeader() {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const activeKey = activeNavKey(pathname, params.get("list"));

  const isDetailOrWatch =
    pathname.startsWith("/watch/") || pathname.startsWith("/movie/") || pathname.startsWith("/tv/");

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [scrolled, setScrolled] = useState(false);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onScroll = (): void => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const id = setTimeout(() => inputRef.current?.focus(), 160);
    return () => clearTimeout(id);
  }, [searchOpen]);

  const submitSearch = (): void => {
    const q = query.trim();
    inputRef.current?.blur();
    setSearchOpen(false);
    startTransition(() => router.push(q ? `/search?${new URLSearchParams({ q })}` : "/search"));
  };

  const closeSearch = (): void => {
    inputRef.current?.blur();
    setSearchOpen(false);
  };

  const handleBack = (): void => {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  const activeSection = NAV_ITEMS.find((item) => item.key === activeKey && item.key !== "home")?.label;

  return (
    <>
      <header
        className={`sticky top-0 z-30 border-b transition-all duration-200 pt-[max(0.625rem,env(safe-area-inset-top))] md:hidden ${
          scrolled
            ? "border-ink/15 bg-paper/92 shadow-md backdrop-blur-xl"
            : "border-ink/10 bg-paper/80 backdrop-blur-xl"
        }`}
      >
        <div className="flex h-14 items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {isDetailOrWatch && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Go back"
                className="grid size-10 shrink-0 place-items-center rounded-full border border-ink/10 bg-paper/85 text-ink shadow-xs transition active:scale-95"
              >
                <ArrowLeft className="size-4.5" strokeWidth={2} />
              </button>
            )}
            <Link href="/" className="flex min-w-0 items-center gap-2.5 transition-transform active:scale-95">
              <img
                src="/Flickra.svg"
                alt=""
                className="size-8 shrink-0 object-contain dark:invert dark:brightness-110 dark:contrast-110"
              />
              <span className="truncate text-lg font-semibold tracking-tight text-ink">Reelio</span>
            </Link>
            {activeSection && (
              <span className="truncate rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-medium text-ink/75">
                {activeSection}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open search"
              aria-expanded={searchOpen}
              className="grid size-10 place-items-center rounded-full border border-ink/10 bg-paper/85 text-ink/80 shadow-xs transition active:scale-95 hover:text-ink"
            >
              <Search className="size-4.5" strokeWidth={1.9} />
            </button>
            <Link
              href="/my-space"
              aria-label="My Space"
              aria-current={activeKey === "my-space" ? "page" : undefined}
              className={`relative grid size-10 place-items-center rounded-full border shadow-xs transition active:scale-95 ${
                activeKey === "my-space"
                  ? "border-ink bg-ink text-paper"
                  : "border-ink/10 bg-paper/85 text-ink/80 hover:text-ink"
              }`}
            >
              <Bookmark className="size-4.5" strokeWidth={1.9} />
              <PendingDot />
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div
        aria-hidden={!searchOpen}
        onClick={closeSearch}
        className={`fixed inset-0 z-40 bg-black/40 backdrop-blur-xs transition-opacity duration-300 md:hidden ${
          searchOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <div
        aria-hidden={!searchOpen}
        className={`fixed inset-x-0 top-0 z-50 border-b border-ink/15 bg-paper/95 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-4 shadow-xl backdrop-blur-xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:hidden ${
          searchOpen ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none -translate-y-full opacity-0"
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider text-muted uppercase">Search</span>
          <button
            type="button"
            tabIndex={searchOpen ? 0 : -1}
            onClick={closeSearch}
            className="rounded-full px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-ink/8 hover:text-ink"
          >
            Cancel
          </button>
        </div>

        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            submitSearch();
          }}
          className="flex items-center gap-2.5"
        >
          <div className="flex h-12 flex-1 items-center gap-2.5 rounded-2xl border border-ink/15 bg-paper px-3.5 shadow-sm focus-within:border-ink/40">
            {pending ? (
              <Loader size="sm" label="Searching" className="shrink-0" />
            ) : (
              <Search className="size-4.5 shrink-0 text-muted" strokeWidth={1.9} />
            )}
            <input
              ref={inputRef}
              type="search"
              tabIndex={searchOpen ? 0 : -1}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") closeSearch();
              }}
              placeholder="Search movies, TV shows, actors…"
              autoComplete="off"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                tabIndex={searchOpen ? 0 : -1}
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-ink/10 hover:text-ink"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <button
            type="submit"
            tabIndex={searchOpen ? 0 : -1}
            aria-label="Submit search"
            className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ink text-paper shadow-sm transition active:scale-95"
          >
            <ArrowRight className="size-5" strokeWidth={2} />
          </button>
        </form>
      </div>
    </>
  );
}
