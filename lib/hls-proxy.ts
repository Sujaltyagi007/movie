import { execFile } from "node:child_process";
import { createHmac, timingSafeEqual } from "node:crypto";

export const PROXY_CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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

export function signHlsToken(url: string, kind: HlsTokenKind, referer?: string): string {
  const payload = referer ? { u: url, k: kind, r: referer } : { u: url, k: kind };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", getSecret()).update(body).digest("base64url").slice(0, 16);
  return `${body}.${mac}`;
}

export function verifyHlsToken(token: string): { u: string; k: HlsTokenKind; r?: string } {
  const dot = token.lastIndexOf(".");
  if (dot < 1) throw new Error("bad token");
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const want = createHmac("sha256", getSecret()).update(body).digest("base64url").slice(0, 16);
  if (mac.length !== want.length) throw new Error("bad mac");
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(want))) throw new Error("bad mac");
  return JSON.parse(Buffer.from(body, "base64url").toString()) as { u: string; k: HlsTokenKind; r?: string };
}

export function buildProxyUrl(url: string, kind: "m" | "s"): string {
  const prefix = getHlsProxyBaseUrl();
  const tok = signHlsToken(url, kind);
  const path = kind === "m" ? `/api/hls/p?t=${tok}` : `/api/hls/s?t=${tok}`;
  return prefix ? `${prefix}${path}` : path;
}

export function rewriteHlsManifest(manifestText: string, upstreamUrl: string): string {
  const base = new URL(upstreamUrl);
  const toProxy = (raw: string, kind: "m" | "s"): string => {
    const abs = new URL(raw, base).toString();
    return buildProxyUrl(abs, kind);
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

function fetchViaCurl(url: string, referer: string, timeoutSec: number, signal?: AbortSignal): Promise<string | null> {
  if (process.env.VERCEL || signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const bin = process.platform === "win32" ? "curl.exe" : "curl";
    const child = execFile(
      bin,
      [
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
        "Accept: text/html,application/xhtml+xml,*/*;q=0.8",
        url,
      ],
      { maxBuffer: 8 * 1024 * 1024, signal },
      (err, stdout) => {
        resolve(err || !stdout ? null : stdout);
      },
    );
    child.on("error", () => resolve(null));
  });
}

const TEXT_CACHE_TTL_MS = 20_000;
const TEXT_CACHE = new Map<string, { readonly text: string; readonly finalUrl: string; readonly at: number }>();

export async function fetchUpstreamText(
  url: string,
  referer: string,
  timeoutMs = 8_000,
  externalSignal?: AbortSignal,
): Promise<{ readonly text: string; readonly finalUrl: string } | null> {
  if (externalSignal?.aborted) return null;

  const cached = TEXT_CACHE.get(url);
  if (cached && Date.now() - cached.at < TEXT_CACHE_TTL_MS) {
    return { text: cached.text, finalUrl: cached.finalUrl };
  }

  const combinedSignal = externalSignal
    ? AbortSignal.any([AbortSignal.timeout(timeoutMs), externalSignal])
    : AbortSignal.timeout(timeoutMs);

  const workerBase = getHlsProxyBaseUrl();

  // When running on Vercel with an external proxy worker configured, route SSR text
  // fetches through the worker first so AWS Lambda datacenter IP blocks are bypassed.
  if (workerBase && process.env.VERCEL) {
    try {
      const tok = signHlsToken(url, "f", referer);
      const res = await fetch(`${workerBase}/api/hls/f?t=${tok}`, {
        cache: "no-store",
        signal: combinedSignal,
      });
      if (res.ok) {
        const finalUrl = res.headers.get("x-final-url") || url;
        const entry = { text: await res.text(), finalUrl };
        TEXT_CACHE.set(url, { ...entry, at: Date.now() });
        return entry;
      }
    } catch {
      if (externalSignal?.aborted) return null;
    }
  }

  const origin = new URL(referer).origin;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": PROXY_CHROME_UA,
        Referer: referer,
        Origin: origin,
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
      cache: "no-store",
      signal: combinedSignal,
    });
    if (res.ok) {
      const entry = { text: await res.text(), finalUrl: res.url || url };
      TEXT_CACHE.set(url, { ...entry, at: Date.now() });
      return entry;
    }
    if (res.status !== 403) {
      return null;
    }
  } catch {
    if (externalSignal?.aborted) return null;
  }

  // Fallback to external worker if configured (even outside Vercel) before trying curl
  if (workerBase && !process.env.VERCEL) {
    try {
      const tok = signHlsToken(url, "f", referer);
      const res = await fetch(`${workerBase}/api/hls/f?t=${tok}`, {
        cache: "no-store",
        signal: combinedSignal,
      });
      if (res.ok) {
        const finalUrl = res.headers.get("x-final-url") || url;
        const entry = { text: await res.text(), finalUrl };
        TEXT_CACHE.set(url, { ...entry, at: Date.now() });
        return entry;
      }
    } catch {
      if (externalSignal?.aborted) return null;
    }
  }

  const viaCurl = await fetchViaCurl(url, referer, Math.max(1, Math.ceil(timeoutMs / 1000)), externalSignal);
  if (!viaCurl) return null;
  const entry = { text: viaCurl, finalUrl: url };
  TEXT_CACHE.set(url, { ...entry, at: Date.now() });
  return entry;
}
