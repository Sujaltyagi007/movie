import { NextRequest } from "next/server";
import { fetchUpstreamText, getMediaReferer, rewriteHlsManifest, verifyHlsToken, type HlsTokenPayload } from "@/lib/hls-proxy";

export const maxDuration = 300;

const ALLOWED_HOSTS = new Set(
  (process.env.HLS_HOST_ALLOWLIST ?? "")
    .split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
);

function isHostAllowed(url: string): boolean {
  if (ALLOWED_HOSTS.size === 0) return true;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return ALLOWED_HOSTS.has(hostname) || [...ALLOWED_HOSTS].some((h) => hostname.endsWith(`.${h}`));
  } catch { return false; }
}

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });
  let tok: HlsTokenPayload;
  try { tok = verifyHlsToken(t); }
  catch { return new Response("bad token", { status: 401 }); }

  if (!isHostAllowed(tok.u)) {
    return new Response("host not allowed", { status: 403 });
  }

  const referer = tok.r || getMediaReferer();

  const upstream = await fetchUpstreamText(tok.u, referer, 15_000, req.signal, { isManifest: true, cookie: tok.c });
  if (!upstream) return new Response("upstream unavailable", { status: 502 });
  const carried = upstream.cookies ?? tok.c;
  const out = rewriteHlsManifest(upstream.text, upstream.finalUrl, tok.r, carried);

  const headers = new Headers({
    "Content-Type": "application/vnd.apple.mpegurl",
    "Cache-Control": "public, max-age=30",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
  });
  if (carried) headers.set("X-Upstream-Cookies", carried);
  // Do not set Content-Length: the rewritten body differs from upstream size

  return new Response(out, { headers });
}

export async function HEAD(req: NextRequest) {
  const res = await GET(req);
  return new Response(null, { status: res.status, headers: res.headers });
}
