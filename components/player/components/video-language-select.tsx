"use client";
import { languageLabel } from "@/lib/media-language";
import { ChevronDown, Languages } from "lucide-react";

export type VideoVersion = { id: string; language: string; src: string };
export { languageLabel };
export function getPreferredVideoLanguage(): string | null { return null }
export function setPreferredVideoLanguage(_language: string) { }
export function pickInitialVersion(versions: VideoVersion[]): VideoVersion | undefined { return versions[0] }
export function VideoLanguageSelect({ versions, value, onChange, className = "" }: { versions: VideoVersion[]; value: string; onChange: (version: VideoVersion) => void; className?: string; }) {
  if (versions.length < 2) return null;
  return (
    <div className={className}>
      <label title="Video language" className="relative inline-flex items-center gap-2 rounded-full bg-black/55 py-2 pl-3 pr-8 text-sm font-medium text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-black/70 touch:min-h-11"   >
        <Languages className="size-4 shrink-0" />
        <span className="sr-only">Video language</span>
        <select value={value} onChange={(e) => { const next = versions.find((v) => v.id === e.target.value); if (next) onChange(next); }} className="max-w-48 cursor-pointer appearance-none truncate bg-transparent outline-none" >
          {versions.map((v) => <option key={v.id} value={v.id} className="bg-night text-white">{languageLabel(v.language)} </option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 size-4 text-white/80" />
      </label>
    </div>
  );
}
