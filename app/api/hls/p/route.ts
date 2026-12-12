import { NextRequest } from "next/server";
import { fetch as undiciFetch, Agent } from "undici";
import { fetchUpstreamText, getMediaReferer, rewriteHlsManifest, verifyHlsToken, PROXY_CHROME_UA, PROXY_CLIENT_HINTS, type HlsTokenPayload } from "@/lib/hls-proxy";

export const maxDuration = 300;

const ALLOWED_HOSTS = new Set((process.env.HLS_HOST_ALLOWLIST ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));

function isHostAllowed(url: string): boolean {
  if (ALLOWED_HOSTS.size === 0) return true;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return ALLOWED_HOSTS.has(hostname) || [...ALLOWED_HOSTS].some((h) => hostname.endsWith(`.${h}`));
  } catch { return false; }
}

const codecCache = new Map<string, { codecs: string; at: number }>();
const CODEC_CACHE_TTL = 300_000;
const sniffAgent = new Agent({ connections: 4, pipelining: 1, keepAliveTimeout: 10_000, connect: { family: 4, timeout: 5_000 } });

function sniffCodecsFromInit(buf: Uint8Array): string {
  const s = Buffer.from(buf).toString("latin1");
  let v: string | null = null;
  let a: string | null = null;
  const avcC = s.indexOf("avcC");
  if (avcC !== -1) {
    const [p, c, l] = [buf[avcC + 4], buf[avcC + 5], buf[avcC + 6]];
    v = "avc1." + [p, c, l].map((n) => n.toString(16).padStart(2, "0")).join("");
  }
  const hvcC = s.indexOf("hvcC");
  if (!v && hvcC !== -1) {
    const general = buf[hvcC + 5];
    const profileCompat = (buf[hvcC + 6] << 24) | (buf[hvcC + 7] << 16) | (buf[hvcC + 8] << 8) | buf[hvcC + 9];
    const level = buf[hvcC + 16];
    const tierFlag = (general >> 5) & 1;
    v = `hev1.${general & 0x1f}.${profileCompat.toString(16)}.${tierFlag ? "H" : "L"}${level}`;
  }
  if (s.includes("mp4a")) a = "mp4a.40.2";
  return [v, a].filter(Boolean).join(",");
}

async function sniffCodecsForMaster(masterText: string, masterUrl: string, referer: string, cookie: string | undefined, signal: AbortSignal): Promise<string | null> {
  const cached = codecCache.get(masterUrl);
  if (cached && Date.now() - cached.at < CODEC_CACHE_TTL) return cached.codecs;

  const lines = masterText.split(/\r?\n/);
  let variantUri: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimStart().startsWith("#EXT-X-STREAM-INF")) {
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j].trim();
        if (l && !l.startsWith("#")) { variantUri = l; break; }
      }
      break;
    }
  }
  if (!variantUri) return null;

  const base = new URL(masterUrl);
  const origin = new URL(referer).origin;
  const headers: Record<string, string> = {
    "User-Agent": PROXY_CHROME_UA, ...PROXY_CLIENT_HINTS,
    Referer: referer, Origin: origin,
    Accept: "*/*", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty",
    ...(cookie ? { Cookie: cookie } : {}),
  };

  try {
    const variantUrl = new URL(variantUri, base).toString();
    const probeSignal = AbortSignal.any([AbortSignal.timeout(8_000), signal]);
    const varRes = await undiciFetch(variantUrl, { dispatcher: sniffAgent, headers, redirect: "follow", signal: probeSignal });
    if (!varRes.ok) return null;
    const varText = await varRes.text();

    const mapMatch = varText.match(/#EXT-X-MAP:URI="([^"]+)"/i);
    if (!mapMatch) return null;

    const initUrl = new URL(mapMatch[1], varRes.url || variantUrl).toString();
    const initRes = await undiciFetch(initUrl, { dispatcher: sniffAgent, headers, redirect: "follow", signal: probeSignal });
    if (!initRes.ok) return null;
    const buf = new Uint8Array(await initRes.arrayBuffer());

    const codecs = sniffCodecsFromInit(buf);
    if (codecs) codecCache.set(masterUrl, { codecs, at: Date.now() });
    return codecs || null;
  } catch { return null; }
}

function injectCodecsOnStreamInf(manifestText: string, codecs: string): string {
  return manifestText.replace(
    /^(#EXT-X-STREAM-INF:(?!.*CODECS=).*)$/gm,
    `$1,CODECS="${codecs}"`,
  );
}

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });
  let tok: HlsTokenPayload;
  try { tok = verifyHlsToken(t); }
  catch { return new Response("bad token", { status: 401 }); }
  if (!isHostAllowed(tok.u)) { return new Response("host not allowed", { status: 403 }) }
  const referer = tok.r || getMediaReferer();
  const upstream = await fetchUpstreamText(tok.u, referer, 15_000, req.signal, { isManifest: true, cookie: tok.c });
  if (!upstream) return new Response("upstream unavailable", { status: 502 });

  let text = upstream.text;
  const isMaster = text.includes("#EXT-X-STREAM-INF");
  const hasCodecs = /CODECS=/i.test(text);
  if (isMaster && !hasCodecs) {
    const sniffed = await sniffCodecsForMaster(text, upstream.finalUrl, referer, tok.c, req.signal);
    if (sniffed) text = injectCodecsOnStreamInf(text, sniffed);
  }

  const carried = upstream.cookies ?? tok.c;
  const out = rewriteHlsManifest(text, upstream.finalUrl, tok.r, carried);

  const headers = new Headers({
    "Content-Type": "application/vnd.apple.mpegurl",
    "Cache-Control": "public, max-age=30",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
  });
  if (carried) headers.set("X-Upstream-Cookies", carried);
  return new Response(out, { headers });
}

export async function HEAD(req: NextRequest) {
  const res = await GET(req);
  return new Response(null, { status: res.status, headers: res.headers });
}
