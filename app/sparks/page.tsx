import type { Metadata } from "next";
import { Radio } from "lucide-react";

export const metadata: Metadata = { title: "Sparks" };

export default function SparksPage() {
  return (
    <div className="pt-6 sm:pt-4">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">Sparks</h1>
      <p className="mt-1.5 text-muted">Live TV and free channels.</p>
      <div className="mt-8 grid place-items-center rounded-3xl border border-dashed border-ink/15 bg-paper/50 px-6 py-20 text-center">
        <Radio className="size-9 text-muted" strokeWidth={1.5} />
        <p className="mt-4 font-medium">Not wired up yet</p>
        <p className="mt-1.5 max-w-sm text-sm text-muted">
          Live TV channels need a real channel/EPG data source (e.g. a licensed free-ad-supported-TV API or an
          IPTV provider with a legitimate feed). TMDB doesn't provide live streams, so this page has no backend
          to call until a provider is chosen.
        </p>
      </div>
    </div>
  );
}
