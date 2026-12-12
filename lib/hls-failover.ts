import Hls from "hls.js";

export function shouldFailoverImmediately(details: string, statusCode?: number): boolean {
  return details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR
    || details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT
    || details === Hls.ErrorDetails.LEVEL_LOAD_ERROR
    || details === Hls.ErrorDetails.LEVEL_LOAD_TIMEOUT
    || details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT
    || statusCode === 502
    || statusCode === 403
    || statusCode === 401
    || statusCode === 410;
}

export function shouldRefetchSource(statusCode?: number): boolean {
  return statusCode === 403 || statusCode === 410;
}

export function canPlayCodec(mimeWithCodec: string): boolean {
  if (typeof window === "undefined") return true;
  if (typeof MediaSource !== "undefined" && typeof MediaSource.isTypeSupported === "function") {
    return MediaSource.isTypeSupported(mimeWithCodec);
  }
  return true;
}

export function canPlayHlsCodecs(codecs: string): boolean {
  if (!codecs) return true;
  const videoCodec = codecs.split(",").map((c) => c.trim()).find(
    (c) => c.startsWith("avc1") || c.startsWith("hev1") || c.startsWith("hvc1") || c.startsWith("vp09") || c.startsWith("av01"),
  );
  if (!videoCodec) return true;
  return canPlayCodec(`video/mp4; codecs="${videoCodec}"`);
}
