export type StreamKind = "hls" | "dash" | "progressive";

export type StreamSource = {
  readonly id: string;
  readonly label: string;
  readonly kind: StreamKind;
  readonly manifestUrl: string;
  readonly providerId?: string;
  readonly resolvedAt?: number;
};

export type StreamSubtitle = { url: string; language: string; label: string };

export type Stream = {
  id: string;
  url: string;
  language: string;
  quality: string;
  height: number;
  kind: "hls" | "file";
  subtitles: StreamSubtitle[];
};

export function normalizeStreams(_json: unknown, _base: string): Stream[] {
  return [];
}
