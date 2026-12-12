export type HlsCodecProfile = {
  readonly hasAvc: boolean;
  readonly hevcOnly: boolean;
  readonly codecsDeclared: boolean;
};

export function getHlsCodecProfile(manifestText: string): HlsCodecProfile {
  const streamInfs = manifestText.match(/^#EXT-X-STREAM-INF:[^\r\n]*/gm);
  if (!streamInfs || streamInfs.length === 0) return { hasAvc: false, hevcOnly: false, codecsDeclared: false };
  const codecs = streamInfs.map((line) => /CODECS="([^"]+)"/i.exec(line)?.[1] ?? "").filter(Boolean);
  if (codecs.length === 0) return { hasAvc: false, hevcOnly: false, codecsDeclared: false };
  const hasAvc = codecs.some((value) => /(?:^|,)\s*avc1\./i.test(value));
  const hasHevc = codecs.some((value) => /(?:^|,)\s*(?:hvc1|hev1)\./i.test(value));
  const hasOtherSupported = codecs.some((value) => /(?:^|,)\s*(?:vp09|vp9|av01)\./i.test(value));
  return { hasAvc, hevcOnly: hasHevc && !hasAvc && !hasOtherSupported, codecsDeclared: true };
}

export function detectCodecFromInitSegment(data: Uint8Array): HlsCodecProfile {
  const has = (fourcc: string): boolean => {
    const a = fourcc.charCodeAt(0), b = fourcc.charCodeAt(1), c = fourcc.charCodeAt(2), d = fourcc.charCodeAt(3);
    for (let i = 0; i <= data.length - 4; i++) {
      if (data[i] === a && data[i + 1] === b && data[i + 2] === c && data[i + 3] === d) return true;
    }
    return false;
  };
  const hasAvc = has("avc1") || has("avc3");
  const hasHevc = has("hev1") || has("hvc1");
  return { hasAvc, hevcOnly: hasHevc && !hasAvc, codecsDeclared: true };
}

export function rewriteHlsMediaUri(line: string, toProxy: (uri: string, kind: "m" | "s") => string): string {
  return line.replace(/URI="([^"]+)"/i, (_match, uri: string) => {
    const kind = /\.m3u8(?:$|[?#])/i.test(uri) ? "m" : "s";
    return `URI="${toProxy(uri, kind)}"`;
  });
}
