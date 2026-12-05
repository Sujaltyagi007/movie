# Reelio (`movie`)

## Overview
Reelio is a Next.js App Router movie and TV discovery application powered by The Movie Database (TMDB). Users browse trending titles, platform rows, genres, movie/TV catalogs and search, watch trailers, and play titles on `/watch/[kind]/[id]` from the server-configured media API (`MEDIA_API_URL`).

## Stack and commands
- **Framework**: Next.js `16.4.6` (App Router, `cacheComponents: true`, `partialPrefetching: true`, Turbopack CSS loader)
- **Language**: TypeScript (`^5`, `strict: true`)
- **UI / Styling**: React `19.3.0`, Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`), `lucide-react` `^1.73.0`, `hls.js` `^1.7.4`, `Google_Sans` via `next/font/google`
- **Package manager**: `pnpm@11.1.0`
- **Commands**:
  - `pnpm dev` — start Next.js development server (`next dev`)
  - `pnpm build` — production build (`next build`)
  - `pnpm start` — start production server (`next start`)
  - `pnpm lint` — run ESLint (`eslint`)
  - `pnpm exec tsc --noEmit` — run TypeScript typecheck

## Directory map
- `app/` — App Router pages, layout, global styles, error and not-found boundaries
  - `app/layout.tsx` — Root shell, Google Sans font, inline pre-paint theme script, `BackgroundLines`, `Rail`, `TopBar`, phone `BottomTabBar` (outside the blurred frame) + bottom spacer, `viewport.themeColor` (light/dark), `appleWebApp` metadata; the app panel uses `overflow-clip` so the phone header can be sticky
  - `app/manifest.ts` — Web app manifest (`/manifest.webmanifest`): standalone display, theme/splash colors from `lib/theme.ts`, icons `/Flickra.svg`, `/icon/192`, `/icon/512`, `/icon/maskable`, shortcuts to Search/Movies/TV
  - `app/icon.tsx` / `app/apple-icon.tsx` — Code-generated PNG app icons (`generateImageMetadata` ids `192`, `512`, `maskable`; 180px Apple icon) drawn by `lib/app-icon.tsx`
  - `app/globals.css` — Tailwind v4 import, `@theme inline` tokens, `:root` / `:root.dark` CSS variables, `.panel-surface`, keyframes
  - `app/page.tsx` — Home page (`TrendingBanner`, trending row, platform rows, movie/TV list rows, `GenreBrowse`)
  - `app/movies/page.tsx` — Movies catalog browser (`BrowseView` with `type="movie"`)
  - `app/tv/page.tsx` — TV shows catalog browser (`BrowseView` with `type="tv"`)
  - `app/search/page.tsx` — Multi-search results page (`?q=`, `?page=`)
  - `app/api/titles/route.ts` — Paginated browse/search feed (`GET /api/titles`). The only API route left.
  - `app/watch/[kind]/[id]/page.tsx` — Watch page: media page payload → `<StreamPlayer streams=[…]>`; movies support provider selection, TV episodes use `?season=&episode=`, anime uses independent `?episode=&audio=sub|dub` routes
  - `app/api/stream/route.ts` — Signed, expiring HLS/media proxy; rewrites playlists and streams range-capable media bodies
  - `app/movie/[id]/page.tsx` — Movie detail page (`DetailHero` with Play → `/watch/movie/[id]` + trailer, `Overview`, `WatchProviders`, `CastRow`, `MediaRow`)
  - `app/tv/[id]/page.tsx` — TV detail page (`DetailHero`, `TvEpisodePlay` season/episode pickers → `/watch/tv/[id]?season=&episode=`, `Overview`, `WatchProviders`, `SeasonsRow`, `CastRow`, `MediaRow`)
  - Both detail pages export `generateStaticParams` (`getPrerenderIds(type, 30)`): trending + popular IDs are prerendered at build; other IDs serve the App Shell first and are cached after their first visit (ISR with Cache Components + Partial Prefetching)
  - `app/error.tsx` — Client error boundary for TMDB/network failures
  - `app/not-found.tsx` — Custom 404 page
- `components/` — UI components (server and client)
  - `components/background-lines.tsx` — Decorative fixed SVG line backdrop
  - `components/rail.tsx` — Desktop left icon navigation rail; exports `DESTINATIONS` (Home, Search, Movies, TV Shows, Coming soon; optional `shortLabel` for the tab bar) shared with `BottomTabBar`
  - `components/bottom-tab-bar.tsx` — Client fixed bottom tab bar for portrait phones (`phone` variant), safe-area aware, hidden while a player/dialog is open
  - `components/top-bar.tsx` — Top navigation bar, `NavLinks`, `HeaderSearch`, `ThemeToggle`; on portrait phones a compact sticky translucent header (logo + theme toggle) with the text nav row hidden
  - `components/nav-links.tsx` — Desktop/mobile route links (`Home`, `Movies`, `TV Shows`, `Coming Soon`) with active state and `useLinkStatus` pending dot; exports `activeNavKey`, `DestinationKey`, `PendingDot`
  - `components/header-search.tsx` — URL-synced `?q=` search: `HeaderSearch` (tablet/desktop/landscape header box) and `MobileSearch` (full-width field at the top of `/search` on portrait phones)
  - `components/theme-toggle.tsx` — Light/dark theme switcher with View Transition radial clip-path reveal; keeps `<meta name="theme-color">` in sync with the in-app theme
  - `components/trending-banner.tsx` — Server wrapper fetching top trending titles + logos/trailers for `BannerCarousel`
  - `components/banner-carousel.tsx` — Client hero carousel with autoplay, progress bar, up-next preview cards, and YouTube `<dialog>` trailer modal
  - `components/browse-filters.tsx` — Client collapsible `Filters` panel and active filter pills for `BrowseView`
  - `components/browse-view.tsx` — Shared catalog filtering/pagination view for `/movies` and `/tv`
  - `components/detail.tsx` — Shared detail page building blocks (`BackLink`, `DetailHero`, `HeroActions` (hero button row; full-width stacked on phones), `DetailActions`, `Fact`, `Overview`, `WatchProviders`, `CastRow`, `SeasonsRow`, `DetailSkeleton`); imports player features through `components/player`
  - `components/genre-browse.tsx` — Client "Browse by genre" section with Movies/TV toggle, themed genre icons, mood hints, and `"All movies"` / `"All TV shows"` link
  - `components/media-card.tsx` — Poster card linking to `/movie/[id]` or `/tv/[id]`
  - `components/media-grid.tsx` — Responsive grid (`MediaGrid`, `MediaGridSkeleton`)
  - `components/infinite-media-grid.tsx` — Client infinite-scroll grid loading next pages from `/api/titles`; merges deferred `initialProviders` (search) into the first page's cards
  - `components/media-row.tsx` — Horizontal scrolling media shelf
  - `components/row-scroller.tsx` — Client horizontal scroll controls for `MediaRow`
- `components/player/` — Playback feature boundary; consumers import from `components/player/index.ts`
  - `components/player/components/stream-player.tsx` — Client `<video>` player over a flat `streams[]` (language × quality). Picking a language or quality = remember time → load that stream (hls.js for `.m3u8`, native for MP4 / Safari HLS) → seek back. Fatal errors fail over to the next untried stream (same language first). Persists language/quality/subtitle prefs and per-title resume position in `localStorage` (`reelio:*`)
  - `components/player/components/stream-player-lazy.tsx` — `ssr: false` wrapper (initial pick reads `localStorage`); exported as `StreamPlayer`
  - `components/player/components/movie-player-controls.tsx` / `movie-player-status.tsx` — Control bar, header menus and status overlays used by `StreamPlayer`
  - `components/player/components/watch-button.tsx` — `Link` to `/watch/...` (`watchHref`)
  - `components/player/components/hero-player.tsx`, `trailer-button.tsx`, `video-language-select.tsx` — In-hero YouTube trailer playback
  - `components/player/components/tv-episode-play.tsx` — Season/episode selects + `WatchButton`
- `lib/` — Shared data, catalog types, and domain helpers
  - `lib/catalog.ts` — Shared client/server types (`MediaType`, `Media`, `ProviderMap`, `MOVIE_LISTS`, `TV_LISTS`, `LISTS`), `mediaHref`, `mediaKey`, `releaseYear`, `formatRuntime`, `imageUrl`
  - `lib/feed.ts` — Paginated feeds for browse/search (`browseFeed`, `searchFeed`, `feedQuery`, `parseFeedQuery`, `getFeedPage`, `getSearchFirstPage`), shared by the pages and `/api/titles`
  - `lib/tmdb.ts` — TMDB REST client (`tmdb`), normalization helpers (`toMedia`, `toDetails`), and `"use cache"` data loaders (`getTrending`, `getList`, `discover`, `searchMulti`, `getGenres`, `getGenreNames`, `getProviders`, `getMovie`, `getTv`, `getBannerExtras`), plus `getPrerenderIds` / `PLACEHOLDER_ID` for detail-page `generateStaticParams`
  - `lib/theme.ts` — `THEME_COLORS` (browser/status bar, match `--panel-top`) and `SPLASH_BACKGROUND`, shared by the layout, manifest and `ThemeToggle`
  - `lib/app-icon.tsx` — `renderAppIcon` (`next/og` `ImageResponse`): renders `public/Flickra.svg` on a light-tinted rounded badge
- `next.config.ts` — Enables `cacheComponents`, `partialPrefetching`, `experimental.agentFeedback`, TMDB remote image patterns, image `qualities: [75, 90]`, and a 31-day `images.minimumCacheTTL`
- `eslint.config.mjs` — ESLint 9 flat config with `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`

## Modules
- **`lib/catalog.ts`**: Client-safe shared constants and helpers for normalized `Media` items, list definitions (`MOVIE_LISTS`, `TV_LISTS`), URL builders (`mediaHref`, `imageUrl`), and formatting (`releaseYear`, `formatRuntime`).
- **`lib/tmdb.ts`**: Server-only TMDB API v3 client with exponential backoff retry (up to 5 attempts on network errors), `"use cache"` + `cacheLife` directives, and regional streaming provider lookup (`REGION` from `TMDB_REGION`, default `US`).
- **`lib/streams.ts`**: Stream types and lenient response normalization.
- **`lib/media/`**: Server-only media API client and validated configuration, sealed-payload decryption/source resolution, and separately cached sub/dub episode metadata.
- **`lib/sign.ts` and `app/api/stream/route.ts`**: Encrypted, expiring proxy capabilities, host allowlisting, private-network checks, dynamic media API Referer, HLS rewriting and streaming/range response handling.
- **`components/player/components/stream-player.tsx`**: see directory map. No manifest parsing, no audio-group switching, no proxy — the browser loads the API's URLs directly.

## Data flow
1. Requests to `/`, `/movies`, `/tv`, and `/search` load normalized `Media` lists from `lib/tmdb.ts` with `"use cache"` and render `MediaRow` / `MediaGrid`. On `/search` without a platform filter, `getSearchFirstPage` returns results immediately and the per-title streaming services as a separate promise, which `InfiniteMediaGrid` merges into the cards after hydration; with a platform filter (and on `/api/titles`) providers stay on the items as before.
2. `/movie/[id]` and `/tv/[id]` render TMDB details only; Play links to `/watch/movie/[id]` or `/watch/tv/[id]?season=&episode=`.
3. `/watch/[kind]/[id]` resolves the selected media page on the server, decrypts its sealed RSC sources, and passes proxy URLs to `StreamPlayer`. Movie provider selection re-fetches the page; anime audio routes and episode metadata are resolved independently.

## Data model
- `Stream` (`lib/streams.ts`): `{ id, url, language, quality, height, kind: "hls" | "file", subtitles: [{ url, language, label }] }`
- `Media` (`lib/catalog.ts`): `{ id, mediaType, title, overview, posterPath, backdropPath, rating, date, genreIds }`
- `Details` / `MovieDetails` / `TvDetails` (`lib/tmdb.ts`): Normalized detail shapes including `genres`, `cast`, `trailerKey`, `related`, `watch` (`WatchOptions | null`), plus `runtime` for movies and `imdbId` / `seasons` / `networks` / `creators` for TV

## API contracts
- `GET /api/titles`: Paginated browse/search feed endpoint backed by `lib/feed.ts`.
- Outbound: `MEDIA_API_URL/movie/{id}` (plus selected provider query) or the configured TV/anime page route; anime episode metadata uses `MEDIA_API_URL/api/episodes` without a session token.
- Outbound media and playlist requests use `/api/stream` with an expiring encrypted capability; arbitrary hosts and private network targets are rejected.
- Routes: `/`, `/movies?list=&genre=&provider=&page=`, `/tv?list=&genre=&provider=&page=`, `/search?q=&page=`, `/movie/[id]`, `/tv/[id]`, `/watch/movie/[id]`, `/watch/tv/[id]?season=&episode=`.

## External services and env vars
- **TMDB API v3** (`https://api.tmdb.org/3`) & **TMDB Images** (`https://image.tmdb.org/t/p`)
- **YouTube** (`https://www.youtube.com/watch?v=...`, `https://www.youtube.com/embed/...`) for trailer playback
- **Environment variables** (`.env`, gitignored; read server-side only):
  - `TMDB_READ_ACCESS` (preferred) or `TMDB_API_KEY` — TMDB auth; `TMDB_REGION` (default `US`), `TMDB_API_BASE` optional
  - `MEDIA_API_URL` — required media provider base URL; trailing slashes are normalized
  - `HLS_PROXY_SECRET` — required (16+ characters) to encrypt expiring proxy capabilities
  - `MEDIA_PROXY_ALLOWED_HOSTS` — optional comma-separated extra HLS/CDN hosts allowed by the proxy

## Conventions
- Next.js 16 `cacheComponents: true` + `partialPrefetching: true`: components reading `useSearchParams` or dynamic `searchParams`/`params` are wrapped in `<Suspense>`.
- Data functions use `"use cache"` paired with `cacheLife("hours" | "days" | "weeks")`.
- Strict TypeScript (`strict: true`), `@/*` path alias, Tailwind v4 CSS theme variables in `app/globals.css`.
- Client feature detection (e.g. `pictureInPictureEnabled`, `matchMedia`) uses `useSyncExternalStore` rather than `setState` inside `useEffect`.
- Responsive variants (app/globals.css): `touch` (coarse pointer), `short` (height ≤ 520px, landscape phones), `phone` (below `md` and not `short`, portrait phones: sticky header, bottom tab bar, `/search` field). `phone` never overlaps `md`/`lg`/`short`, so phone-only rules don't depend on CSS order.

## Decisions
- **2026-11-17**: Initialized `brain.md` from existing codebase.
- **2026-11-18**: Integrated Internet Archive (`archive.org`) public-domain movie lookup and a responsive HTML5 `<MoviePlayer />` on `/movie/[id]`, keeping caching inside `fetchArchiveMatchCached` so transient network failures return `null` without caching errors, and enforcing title + year (`±2`) + runtime checks so modern remakes and trailers are rejected.
- **2026-11-19**: Redesigned the home page "Browse by genre" section into `components/genre-browse.tsx` using Reelio's `bg-paper` surface tokens, distinct genre icons, mood hints, a Movies/TV Shows toggle, and a `2 -> 3 -> 4 -> 5` column responsive grid.
- **2026-11-20**: Extended `lib/stream.ts` with movie, TV episode (`STREAM_EPISODE`), VidSrc list (`STREAM_MOVIE_LIST`, `STREAM_TV_LATEST`), and subtitle (`withSubtitle` / `?sub.info=`) URL builders; updated `/api/stream/[id]` (`POST` JSON payload keeping episode/subtitle parameters out of URLs), `getTv` (`imdbId` via `external_ids`), and `/tv/[id]` (`TvEpisodePlay`).
- **2026-11-20**: Added automatic multi-language VidSrc `sub.info` support (`lib/vidsrc-subtitles.ts`, `/api/subtitles/vidsrc`, `/api/subtitles/track`) backed by keyless `opensubtitles-v3.strem.io` and normalized to CORS-enabled WebVTT (`en`, `hi`, `ta`, `te`, etc.).
- **2026-11-23**: Added `hls.js` (`hooks/use-hls.ts`) and connected `useStreams` (`hooks/use-streams.ts`) + `/api/streams/[type]/[id]` into `VideoPlayButton`, `HeroStage`, and `MoviePlayer` for direct `.m3u8` multi-audio/server playback with fallback to `/api/stream/[id]`.
- **2026-11-23**: Wired `lib/resolver.js` into `GET /api/streams/[type]/[id]` as a fallback for `type === "movie"` when `MEDIA_API_URL` is unset or fails, keeping the `{ servers }` JSON contract and leaving `tv` without hosted streams returning empty `servers` for `POST /api/stream/[id]` fallback.
- **2026-11-23**: Removed all `lib/*.test.ts` unit test files per user request.
- **2026-11-23**: Fixed `\u0026` unescaping, `tv` `season`/`episode` gate params, host deduplication, and 10s `AbortController` `mint()` timeout in `lib/resolver.js`; updated `isHlsSourceUrl` for `/api/hls`; added `GET /api/hls` proxy route (omitting `export const runtime`/`dynamic` due to `cacheComponents: true`).
- **2026-11-23**: Updated `/api/streams/[type]/[id]` (`lib/streams-resolver.ts`, 10m in-memory cache, `audioScore`, `deadSources`, reconciled `{ sources, servers }` with `/api/hls?u=` URLs), `hooks/use-streams.ts` (`sources ?? servers` + `/api/hls?u=` guard), `GET /api/audio/[type]/[id]`, and `GET /api/sub/[id]` (`lib/subtitles-lookup.ts`, `/api/subtitles/track` fallback).
- **2026-11-23**: Added token forwarding and context caching to the former stream resolver, deriving its Referer from the then-configured upstream.
- **2026-11-23**: Bound `mintContextCache` TTL to the `apiToken` JWT `exp` (~60s) and added automatic re-gate refresh via `&ctx=` (`originMetaCache`) in `lib/resolver.js` / `/api/hls` so `/api/hls` succeeds even after `apiToken` expiry or on cold instances.
- **2026-11-23**: Added singleflight coalescing (`inFlightResolve`, `inFlightManifest`, `inFlightSubtitles`, `inFlightStreams`), WASM module caching (`wasmCache`), warmup-skip fast path in `mint()`, 60s DNS cache and binary `ReadableStream` segment passthrough in `/api/hls`, cached master audio renditions in `lib/streams-resolver.ts`, and `hls.js` VOD buffer/prefetch tuning in `hooks/use-hls.ts`.
- **2026-11-23**: Performance pass 1: lazy-loaded `hls.js` in `hooks/use-hls.ts` and `MoviePlayer` via `components/movie-player-lazy.tsx` in `HeroStage`/`VideoPlayButton` (removes hls.js from initial detail-page JS), streamed the Internet Archive lookup on `/movie/[id]` instead of blocking the page, parallelized archive candidate metadata fetches, set `images.minimumCacheTTL` to 31 days (TMDB image paths are immutable), and lowered banner thumbnail quality to 75.
- **2026-11-23**: Performance pass 2: added `generateStaticParams` to `/movie/[id]` and `/tv/[id]` (30 trending + popular IDs each, placeholder fallback that 404s if TMDB is unreachable at build), and deferred search-result provider badges on unfiltered `/search` (`getSearchFirstPage`, `InfiniteMediaGrid` `initialProviders`) so the grid no longer waits on one TMDB call per result.
- **2026-11-23**: Installable mobile app: `app/manifest.ts`, code-generated icons, theme-color/Apple web-app metadata, a bottom tab bar + sticky compact header on portrait phones, search moved to a field on `/search` for phones (header search toggle removed there), tap-highlight/`touch-action` tweaks and no overscroll bounce in standalone mode. No service worker (installs without one; avoids serving stale pages).
- **2026-11-23**: Phone-width polish (checked with Chrome device emulation at 390×844 and 360×780, light and dark): hero buttons stack full width on phones (`HeroActions`), "Where to watch" providers use a two-column grid with truncated names on phones, tab bar uses the short label "Upcoming". Fixed `InfiniteMediaGrid` crashing on `/search` results: a Server Component promise arrives as a thenable whose `.then()` returns undefined, so it is wrapped in `Promise.resolve()` before chaining.
- **2026-11-23**: Cached per-origin 4h `/generate.php` tokens in-process (`mintedTokenCache` on `globalThis`, outside `manifestCache`/`sources`) with automatic `401`/`403` eviction + single re-mint retry in `/api/hls`, preventing repeated 60s `vsembed.ru` re-gating and `over-cap` errors during playback/scrubbing.
- **2026-11-23**: Sealed `/api/hls?u=` target URLs and `ctx` with server-side AES-256-GCM (`lib/hls-token.ts`) and redacted upstream CDN hostnames (`Server 1`, etc.) and `file_name` from `/api/streams/[type]/[id]` client JSON so no upstream URLs or hosts appear in browser DevTools.
- **2026-11-24**: Shipped the former server-side audio selection and stream-source fallback flow; those upstream-specific modules were subsequently removed.
- **2026-11-24**: Wired multi-language subtitles (`getAllAvailableSubtitles`) and audio language metadata (`audio_language`, `audio_tracks`) from `/api/streams/[type]/[id]` through `useStreams` and `VideoPlayButton` into `MoviePlayer` (with cookie-synced `reelio_video_language` preference and `/api/streams/...?audio=` HLS switching) so users can see and select subtitle and audio languages during playback.

- **2026-12-04**: Playback now resolves sealed media page payloads from `MEDIA_API_URL`, keeps page session tokens request-scoped, resolves anime episodes separately for sub/dub, and serves playlists/segments through the application proxy.

## Known gaps
- No automated test runner or unit test files.
- Stream URLs are played by the browser directly: HLS via hls.js needs CORS on the stream host; subtitle `<track>`s must be WebVTT and same-origin or CORS-enabled.

## Last verified
- **Date**: 2026-12-04 — `tsc`, `eslint`, `next build` pass; watch page verified against a mock stream API (placeholders, Bearer key, lenient normalisation). In-browser playback not exercised.
