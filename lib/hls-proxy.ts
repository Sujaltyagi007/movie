import { execFile } from "node:child_process";
import { createHmac, timingSafeEqual } from "node:crypto";
import { fetchUpstreamTextViaNode } from "@/lib/upstream-fetch";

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

export function getHlsProxyBaseUrl(): string {
  const raw = process.env.HLS_PROXY_BASE_URL?.trim() || process.env.NEXT_PUBLIC_HLS_PROXY_BASE?.trim() || "";
  return raw.replace(/\/+$/, "");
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
  const prefix = getHlsProxyBaseUrl();
  const tok = signHlsToken(url, kind, referer, extra);
  const path = kind === "m" ? `/api/hls/p?t=${tok}` : `/api/hls/s?t=${tok}`;
  return prefix ? `${prefix}${path}` : path;
}

export function rewriteHlsManifest(
  manifestText: string,
  upstreamUrl: string,
  referer?: string,
  cookie?: string,
): string {
  const base = new URL(upstreamUrl);
  const toProxy = (raw: string, kind: "m" | "s"): string => {
    const abs = new URL(raw, base).toString();
    return buildProxyUrl(abs, kind, referer, cookie ? { cookie } : undefined);
  };

  let expectPlaylistUri = false;

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const l = line.trim();
      if (!l) return l;
      if (l.startsWith("#EXT-X-STREAM-INF")) {
        expectPlaylistUri = true;
        return l;
      }
      if (l.startsWith("#EXT-X-KEY") || l.startsWith("#EXT-X-MAP")) {
        return l.replace(/URI="([^"]+)"/i, (_m, u: string) => `URI="${toProxy(u, "s")}"`);
      }
      if (l.startsWith("#EXT-X-MEDIA") || l.startsWith("#EXT-X-I-FRAME-STREAM-INF")) {
        return l.replace(/URI="([^"]+)"/i, (_m, u: string) => `URI="${toProxy(u, "m")}"`);
      }
      if (l.startsWith("#")) return l;
      const isPlaylist = expectPlaylistUri || /\.m3u8(?:$|[?#])/i.test(l);
      expectPlaylistUri = false;
      return toProxy(l, isPlaylist ? "m" : "s");
    })
    .join("\n");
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
    const entry: UpstreamTextResult = {
      text: r.text,
      finalUrl: r.finalUrl,
      ...(r.cookies ? { cookies: r.cookies } : {}),
    };
    TEXT_CACHE.set(cacheKey, { ...entry, at: Date.now() });
    return entry;
  };

  const combinedSignal = externalSignal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), externalSignal]) : AbortSignal.timeout(timeoutMs);

  const workerBase = getHlsProxyBaseUrl();
  const tryWorker = async (): Promise<UpstreamTextResult | null> => {
    const tok = signHlsToken(url, "f", referer, { cookie: options?.cookie, isApi: options?.isApi });
    const res = await fetch(`${workerBase}/api/hls/f?t=${tok}`, {
      cache: "no-store",
      signal: combinedSignal,
    });
    if (!res.ok) return null;
    const finalUrl = res.headers.get("x-final-url") || url;
    const cookies = res.headers.get("x-upstream-cookies") || undefined;
    const entry: UpstreamTextResult = { text: await res.text(), finalUrl, ...(cookies ? { cookies } : {}) };
    TEXT_CACHE.set(cacheKey, { ...entry, at: Date.now() });
    return entry;
  };


  if (process.env.VERCEL) {
    try {
      const direct = await tryDirectNode();
      if (direct) return direct;
    } catch {
      if (externalSignal?.aborted) return null;
    }
    if (workerBase) {
      try {
        const viaWorker = await tryWorker();
        if (viaWorker) return viaWorker;
      } catch {
        if (externalSignal?.aborted) return null;
      }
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

  // Fallback to external worker if configured (even outside Vercel) before trying curl
  if (workerBase && !process.env.VERCEL) {
    try {
      const viaWorker = await tryWorker();
      if (viaWorker) return viaWorker;
    } catch {
      if (externalSignal?.aborted) return null;
    }
  }

  const viaCurl = await fetchViaCurl(url, referer, Math.max(1, Math.ceil(timeoutMs / 1000)), externalSignal, options);
  if (!viaCurl) return null;
  const entry: UpstreamTextResult = { text: viaCurl, finalUrl: url };
  TEXT_CACHE.set(cacheKey, { ...entry, at: Date.now() });
  return entry;
}
