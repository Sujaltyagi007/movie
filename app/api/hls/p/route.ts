import { NextRequest } from "next/server";
import { fetch as undiciFetch, Agent } from "undici";
import { getMediaReferer, rewriteHlsManifest, verifyHlsToken, PROXY_CHROME_UA, PROXY_CLIENT_HINTS, type HlsTokenPayload } from "@/lib/hls-proxy";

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

function sniffCodecsFromInit(buf: Buffer): string | null {
  const s = buf.toString("latin1");
  const h = (n: number) => n.toString(16).padStart(2, "0");

  let v: string | null = null;
  const stsd = s.indexOf("stsd");
  if (stsd >= 0 && stsd + 20 <= buf.length) {
    const fourcc = s.slice(stsd + 16, stsd + 20);

    if (fourcc === "avc1" || fourcc === "avc3") {
      const avcC = s.indexOf("avcC");
      if (avcC >= 0 && avcC + 7 < buf.length) {
        v = `${fourcc}.${h(buf[avcC + 5])}${h(buf[avcC + 6])}${h(buf[avcC + 7])}`;
      }
    } else if (fourcc === "hvc1" || fourcc === "hev1") {
      const hvcC = s.indexOf("hvcC");
      if (hvcC >= 0 && hvcC + 17 < buf.length) {
        const p = hvcC + 5;
        const profileIdc = buf[p + 1] & 0x1f;
        const compat = buf.readUInt32BE(p + 2);
        const level = buf[p + 12];
        v = `${fourcc}.${profileIdc}.${compat.toString(16).replace(/^0+/, "") || "0"}.L${level}`;
      }
    }
  }

  const a = s.includes("mp4a") ? "mp4a.40.2" : null;
  if (!v && !a) return null;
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
    if (!varRes.ok) { console.error("[CODEC] variant fetch", varRes.status, variantUrl); return null; }
    const varText = await varRes.text();

    const mapMatch = varText.match(/#EXT-X-MAP:URI="([^"]+)"/i);
    if (!mapMatch) { console.error("[CODEC] no EXT-X-MAP in variant"); return null; }

    const initUrl = new URL(mapMatch[1], varRes.url || variantUrl).toString();
    const initRes = await undiciFetch(initUrl, { dispatcher: sniffAgent, headers, redirect: "follow", signal: probeSignal });
    if (!initRes.ok) { console.error("[CODEC] init fetch", initRes.status, initUrl); return null; }
    const buf = Buffer.from(await initRes.arrayBuffer());

    const codecs = sniffCodecsFromInit(buf);
    if (!codecs) console.error("[CODEC] sniff returned null, buf size", buf.length);
    if (codecs) codecCache.set(masterUrl, { codecs, at: Date.now() });
    return codecs || null;
  } catch (err) { console.error("[CODEC] sniff error:", err instanceof Error ? err.message : err); return null; }
}

function injectCodecsOnStreamInf(manifestText: string, codecs: string): string {
  return manifestText.replace(
    /^(#EXT-X-STREAM-INF:(?!.*CODECS=).*)$/gm,
    `$1,CODECS="${codecs}"`,
  );
}

const manifestAgent = new Agent({ connections: 8, pipelining: 1, keepAliveTimeout: 15_000, connect: { family: 4, timeout: 5_000 } });

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });
  let tok: HlsTokenPayload;
  try { tok = verifyHlsToken(t); }
  catch { return new Response("bad token", { status: 401 }); }
  if (!isHostAllowed(tok.u)) { return new Response("host not allowed", { status: 403 }) }
  const referer = tok.r || getMediaReferer();
  const origin = new URL(referer).origin;
  const reqHeaders: Record<string, string> = {
    "User-Agent": PROXY_CHROME_UA, ...PROXY_CLIENT_HINTS,
    Referer: referer, Origin: origin,
    Accept: "*/*", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty",
    ...(tok.c ? { Cookie: tok.c } : {}),
  };
  const probeSignal = AbortSignal.any([AbortSignal.timeout(15_000), req.signal]);
  let res: Awaited<ReturnType<typeof undiciFetch>>;
  try {
    res = await undiciFetch(tok.u, { dispatcher: manifestAgent, headers: reqHeaders, redirect: "follow", signal: probeSignal });
  } catch (err) {
    console.error("[HLS/p] manifest fetch error:", err instanceof Error ? err.message : err);
    return new Response("upstream unavailable", { status: 502 });
  }
  if (!res.ok) {
    console.error("[HLS/p] manifest fetch", res.status, tok.u.slice(0, 100));
    return new Response(`upstream ${res.status}`, { status: 502 });
  }
  const upstream = { text: await res.text(), finalUrl: (res.url || tok.u), cookies: tok.c };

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
