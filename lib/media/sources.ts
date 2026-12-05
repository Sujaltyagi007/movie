import { type Stream } from "@/lib/streams";

export type MediaKind = "movie" | "tv" | "anime";
export type MediaServer = { id: string; label: string; tag?: string };
export type MediaSources = {
  streams: Stream[];
  servers: MediaServer[];
  provider: string;
  failed: boolean;
  selectedProviderId: string | null;
  providerUnavailable?: boolean;
};
export type ResolveOptions = {
  season?: number;
  episode?: number;
  audio?: "sub" | "dub";
  provider?: string | null;
};

export async function resolveMediaSources(_kind: MediaKind, _id: string, _options: ResolveOptions = {}): Promise<MediaSources> {
  return { streams: [], servers: [], provider: "", failed: true, selectedProviderId: null };
}
