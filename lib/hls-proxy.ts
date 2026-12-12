import { execFile } from "node:child_process";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookieHeaderFrom, fetchUpstreamTextViaNode } from "@/lib/egress-fetch";
import { rewriteHlsMediaUri } from "./hls-manifest";

export const PROXY_CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const PROXY_CLIENT_HINTS: Readonly<Record<string, string>> = {
  "Sec-Ch-Ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Ch-Ua-Platform": '"Windows"',
};

export type HlsTokenKind = "m" | "s" | "f";

function getSecret(): string {
  const secret = process.env.HLS_PROXY_SECRET?.trim() || process.env.PROXY_SECRET?.trim();
  if (!secret) throw new Error("Missing HLS_PROXY_SECRET environment variable");
  return secret;
}

export function getMediaBaseUrl(): string {
  const base = process.env.MEDIA_API_URL?.trim();
  if (!base) throw new Error("Missing MEDIA_API_URL environment variable");
  return base.replace(/\/+$/, "");
}

export function getMediaReferer(): string {
  return `${getMediaBaseUrl()}/`;
}

export type HlsTokenPayload = {
  readonly u: string;
  readonly k: HlsTokenKind;
  readonly r?: string;
  readonly c?: string;
  readonly a?: 1;
};

export function signHlsToken(
  url: string,
  kind: HlsTokenKind,
  referer?: string,
  extra?: { readonly cookie?: string; readonly isApi?: boolean },
): string {
  const payload: HlsTokenPayload = {
    u: url,
    k: kind,
    ...(referer ? { r: referer } : {}),
    ...(extra?.cookie ? { c: extra.cookie } : {}),
    ...(extra?.isApi ? { a: 1 as const } : {}),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", getSecret()).update(body).digest("base64url").slice(0, 16);
  return `${body}.${mac}`;
}

export function verifyHlsToken(token: string): HlsTokenPayload {
  const dot = token.lastIndexOf(".");
  if (dot < 1) throw new Error("bad token");
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const want = createHmac("sha256", getSecret()).update(body).digest("base64url").slice(0, 16);
  if (mac.length !== want.length) throw new Error("bad mac");
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(want))) throw new Error("bad mac");
  return JSON.parse(Buffer.from(body, "base64url").toString()) as HlsTokenPayload;
}

export function buildProxyUrl(
  url: string,
  kind: "m" | "s",
  referer?: string,
  extra?: { readonly cookie?: string; readonly isApi?: boolean },
): string {
  const tok = signHlsToken(url, kind, referer, extra);
  return kind === "m" ? `/api/hls/p?t=${tok}` : `/api/hls/s?t=${tok}`;
}

function getMediaHost(upstreamUrl: string): string {
  try { return new URL(upstreamUrl).hostname; } catch { return ""; }
}

function isKeyOrInitSegment(line: string): boolean {
  return line.startsWith("#EXT-X-KEY") || line.startsWith("#EXT-X-MAP");
}

function getRootDomain(hostname: string): string {
  const parts = hostname.split(".");
  return parts.length > 2 ? parts.slice(-2).join(".") : hostname;
}

function segmentHostDiffers(uri: string, base: URL, mediaHost: string): boolean {
  try {
    const resolved = new URL(uri, base);
    return getRootDomain(resolved.hostname) !== getRootDomain(mediaHost);
  } catch { return false; }
}

const HEVC_CODEC_RE = /^(?:hev1|hvc1)\./i;

function hasHevcCodec(streamInfLine: string): boolean {
  const m = streamInfLine.match(/CODECS="([^"]+)"/i);
  if (!m) return false;
  return m[1].split(",").some((c) => HEVC_CODEC_RE.test(c.trim()));
}

function filterHevcVariants(lines: string[]): string[] {
  const variants: { infIdx: number; uriIdx: number; hevc: boolean }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("#EXT-X-STREAM-INF")) {
      let uriIdx = i + 1;
      while (uriIdx < lines.length && (!lines[uriIdx] || lines[uriIdx].startsWith("#"))) uriIdx++;
      if (uriIdx < lines.length) {
        variants.push({ infIdx: i, uriIdx, hevc: hasHevcCodec(lines[i]) });
      }
    }
  }
  if (variants.length === 0) return lines;
  const hasNonHevc = variants.some((v) => !v.hevc);
  if (!hasNonHevc) return lines;
  const dropLines = new Set<number>();
  for (const v of variants) {
    if (v.hevc) { dropLines.add(v.infIdx); dropLines.add(v.uriIdx); }
  }
  return lines.filter((_, i) => !dropLines.has(i));
}

export function rewriteHlsManifest(
  manifestText: string,
  upstreamUrl: string,
  referer?: string,
  cookie?: string,
): string {
  const base = new URL(upstreamUrl);
  const mediaHost = getMediaHost(upstreamUrl);
  const toProxy = (raw: string, kind: "m" | "s"): string => {
    const abs = new URL(raw, base).toString();
    return buildProxyUrl(abs, kind, referer, cookie ? { cookie } : undefined);
  };

  let lines = manifestText.split(/\r?\n/);
  const isMaster = lines.some((l) => l.trimStart().startsWith("#EXT-X-STREAM-INF"));
  if (isMaster) lines = filterHevcVariants(lines);
  const out: string[] = [];
  let expectPlaylistUri = false;
  let inCueOut = false;
  let skipDiscontinuityAfterCueIn = false;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) { out.push(l); continue; }

    // Ad removal: strip CUE-OUT/CUE-IN pairs and segments between them
    if (l.startsWith("#EXT-X-CUE-OUT")) { inCueOut = true; continue; }
    if (l.startsWith("#EXT-X-CUE-IN")) { inCueOut = false; skipDiscontinuityAfterCueIn = true; continue; }
    if (inCueOut) continue;
    if (skipDiscontinuityAfterCueIn && l === "#EXT-X-DISCONTINUITY") { skipDiscontinuityAfterCueIn = false; continue; }
    skipDiscontinuityAfterCueIn = false;

    // Drop SCTE-35 comment blocks
    if (l.startsWith("#EXT-X-DATERANGE") && /SCTE35/i.test(l)) continue;
    if (l.startsWith("#EXT-OATCLS") || l.startsWith("#EXT-X-SCTE35")) continue;

    // Master playlist: skip ad renditions
    if (l.startsWith("#EXT-X-MEDIA") && /GROUP-ID="[^"]*ad[^"]*"/i.test(l)) continue;

    if (l.startsWith("#EXT-X-STREAM-INF")) {
      expectPlaylistUri = true;
      out.push(l);
      continue;
    }
    if (isKeyOrInitSegment(l)) {
      out.push(l.replace(/URI="([^"]+)"/i, (_m, u: string) => `URI="${toProxy(u, "s")}"`));
      continue;
    }
    if (l.startsWith("#EXT-X-MEDIA")) {
      out.push(rewriteHlsMediaUri(l, toProxy));
      continue;
    }
    if (l.startsWith("#EXT-X-I-FRAME-STREAM-INF")) {
      out.push(l.replace(/URI="([^"]+)"/i, (_m, u: string) => `URI="${toProxy(u, "m")}"`));
      continue;
    }
    if (l.startsWith("#")) { out.push(l); continue; }

    // URI line: check for cross-origin ad segments
    const isPlaylist = expectPlaylistUri || /\.m3u8(?:$|[?#])/i.test(l);
    expectPlaylistUri = false;
    if (!isPlaylist && mediaHost && segmentHostDiffers(l, base, mediaHost)) continue;
    out.push(toProxy(l, isPlaylist ? "m" : "s"));
  }

  return out.join("\n");
}

export type UpstreamFetchOptions = {
  readonly cookie?: string;
  readonly isApi?: boolean;
  readonly isManifest?: boolean;
  readonly skipCache?: boolean;
};

export type UpstreamTextResult = {
  readonly text: string;
  readonly finalUrl: string;
  readonly cookies?: string;
};

function extractCookies(headers: Headers): string | undefined {
  const rawList =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : (headers.get("set-cookie")?.split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/) ?? []);
  if (rawList.length === 0) return undefined;
  const jar = new Map<string, string>();
  for (const raw of rawList) {
    const pair = raw.split(";")[0]?.trim();
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq < 1) continue;
    jar.set(pair.slice(0, eq).trim(), pair);
  }
  return jar.size > 0 ? [...jar.values()].join("; ") : undefined;
}

function fetchViaCurl(
  url: string,
  referer: string,
  timeoutSec: number,
  signal?: AbortSignal,
  options?: UpstreamFetchOptions,
): Promise<string | null> {
  if (process.env.VERCEL || signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const bin = process.platform === "win32" ? "curl.exe" : "curl";
    const args = [
      "-fsSL",
      "--max-time",
      String(timeoutSec),
      "-A",
      PROXY_CHROME_UA,
      "-H",
      `Referer: ${referer}`,
      "-H",
      `Origin: ${new URL(referer).origin}`,
      "-H",
      options?.isApi ? "Accept: */*" : "Accept: text/html,application/xhtml+xml,*/*;q=0.8",
    ];
    if (options?.isApi) {
      args.push("-H", "Sec-Fetch-Site: same-origin", "-H", "Sec-Fetch-Mode: cors", "-H", "Sec-Fetch-Dest: empty");
    }
    if (options?.cookie) {
      args.push("-H", `Cookie: ${options.cookie}`);
    }
    args.push(url);
    const child = execFile(
      bin,
      args,
      { maxBuffer: 8 * 1024 * 1024, signal },
      (err, stdout) => {
        resolve(err || !stdout ? null : stdout);
      },
    );
    child.on("error", () => resolve(null));
  });
}

const TEXT_CACHE_TTL_MS = 20_000;
const TEXT_CACHE = new Map<string, UpstreamTextResult & { readonly at: number }>();

export async function fetchUpstreamText(
  url: string,
  referer: string,
  timeoutMs = 8_000,
  externalSignal?: AbortSignal,
  options?: UpstreamFetchOptions,
): Promise<UpstreamTextResult | null> {
  if (externalSignal?.aborted) return null;

  const cacheKey = options?.cookie ? `${url}::${options.cookie}` : url;
  if (!options?.skipCache) {
    const cached = TEXT_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.at < TEXT_CACHE_TTL_MS) {
      return { text: cached.text, finalUrl: cached.finalUrl, cookies: cached.cookies };
    }
  }

  const tryDirectNode = async (): Promise<UpstreamTextResult | null> => {
    const r = await fetchUpstreamTextViaNode(url, {
      referer,
      cookie: options?.cookie,
      isApi: options?.isApi,
      isManifest: options?.isManifest,
      family: 4,
      timeoutMs,
      signal: combinedSignal,
    });
    if (!r?.ok || r.text === undefined) return null;
    const cookies = r.cookies?.length ? cookieHeaderFrom(r.cookies) : undefined;
    const entry: UpstreamTextResult = {
      text: r.text,
      finalUrl: r.finalUrl,
      ...(cookies ? { cookies } : {}),
    };
    TEXT_CACHE.set(cacheKey, { ...entry, at: Date.now() });
    return entry;
  };

  const combinedSignal = externalSignal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), externalSignal]) : AbortSignal.timeout(timeoutMs);

  if (process.env.VERCEL) {
    try {
      const direct = await tryDirectNode();
      if (direct) return direct;
    } catch {
      if (externalSignal?.aborted) return null;
    }
    return null;
  }

  const origin = new URL(referer).origin;
  try {
    const reqHeaders: Record<string, string> = {
      "User-Agent": PROXY_CHROME_UA,
      ...PROXY_CLIENT_HINTS,
      Referer: referer,
      Origin: origin,
      Accept: options?.isApi || options?.isManifest ? "*/*" : "text/html,application/xhtml+xml,*/*;q=0.8",
    };
    if (options?.isApi) {
      reqHeaders["Sec-Fetch-Site"] = "same-origin";
      reqHeaders["Sec-Fetch-Mode"] = "cors";
      reqHeaders["Sec-Fetch-Dest"] = "empty";
    } else if (options?.isManifest) {
      reqHeaders["Sec-Fetch-Site"] = "cross-site";
      reqHeaders["Sec-Fetch-Mode"] = "cors";
      reqHeaders["Sec-Fetch-Dest"] = "empty";
    }
    if (options?.cookie) {
      reqHeaders.Cookie = options.cookie;
    }
    const res = await fetch(url, {
      headers: reqHeaders,
      cache: "no-store",
      signal: combinedSignal,
    });
    if (res.ok) {
      const cookies = extractCookies(res.headers);
      const entry: UpstreamTextResult = {
        text: await res.text(),
        finalUrl: res.url || url,
        ...(cookies ? { cookies } : {}),
      };
      TEXT_CACHE.set(cacheKey, { ...entry, at: Date.now() });
      return entry;
    }
    if (res.status !== 403 && res.status !== 429) {
      return null;
    }
  } catch {
    if (externalSignal?.aborted) return null;
  }

  // Fallback to egress-fetch chain (jina/relay/proxy/direct) before curl
  try {
    const viaEgress = await tryDirectNode();
    if (viaEgress) return viaEgress;
  } catch {
    if (externalSignal?.aborted) return null;
  }

  const viaCurl = await fetchViaCurl(url, referer, Math.max(1, Math.ceil(timeoutMs / 1000)), externalSignal, options);
  if (!viaCurl) return null;
  const entry: UpstreamTextResult = { text: viaCurl, finalUrl: url };
  TEXT_CACHE.set(cacheKey, { ...entry, at: Date.now() });
  return entry;
}
