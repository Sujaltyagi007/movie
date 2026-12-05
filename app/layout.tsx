import "./globals.css";
import { Suspense } from "react";
import { THEME_COLORS } from "@/lib/theme";
import { Google_Sans } from "next/font/google";
import type { Metadata, Viewport } from "next";
import { Rail, RailView } from "@/components/rail";
import { BackgroundLines } from "@/components/background-lines";
import { MobileHeader, MobileHeaderView } from "@/components/mobile-header";
import { BottomTabBar, BottomTabBarView } from "@/components/bottom-tab-bar";

const googleSans = Google_Sans({
  variable: "--font-google-sans",
  subsets: ["latin"], adjustFontFallback: false,
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: { default: "Reelio — Find your next favorite film", template: "%s · Reelio" },
  description: "Discover trending, top rated and upcoming movies, powered by TMDB.",
  applicationName: "Reelio",
  icons: {
    icon: [
      { url: "/Flickra.svg", type: "image/svg+xml" },
      { url: "/icon/192", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/Flickra.svg",
    apple: "/apple-icon",
  },
  appleWebApp: { capable: true, title: "Reelio", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("theme");var d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${googleSans.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <div className="relative mx-auto flex min-h-dvh max-w-[1600px] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
          <div className="flex w-full gap-2.5 sm:rounded-[28px] sm:border sm:border-paper/60 sm:bg-paper/35 sm:p-2.5 sm:backdrop-blur-xl short:p-2">
            <Suspense fallback={<RailView />}>
              <Rail />
            </Suspense>
            <div className="panel-surface relative flex min-w-0 flex-1 flex-col overflow-clip sm:rounded-[22px] sm:shadow-panel">
              <BackgroundLines />
              <Suspense fallback={<MobileHeaderView />}>
                <MobileHeader />
              </Suspense>
              <main className="relative z-10 flex flex-1 flex-col px-4 pt-3 pb-[max(2.25rem,calc(env(safe-area-inset-bottom)+1.25rem))] sm:px-8 sm:pt-5 lg:px-10 short:px-4">{children}</main>
              <div aria-hidden className="relative z-10 h-[calc(4rem+env(safe-area-inset-bottom))] shrink-0 md:hidden" />
            </div>
          </div>
        </div>
        <Suspense fallback={<BottomTabBarView />}>
          <BottomTabBar />
        </Suspense>
      </body>
    </html>
  );
}
