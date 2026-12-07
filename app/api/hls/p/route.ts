import { NextRequest } from "next/server";
import { fetchUpstreamText, getMediaReferer, rewriteHlsManifest, verifyHlsToken, type HlsTokenPayload } from "@/lib/hls-proxy";

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });
  let tok: HlsTokenPayload;
  try { tok = verifyHlsToken(t) }
  catch { return new Response("bad token", { status: 401 }) }
  const referer = tok.r || getMediaReferer();
  const upstream = await fetchUpstreamText(tok.u, referer, 10_000, req.signal, { isManifest: true, cookie: tok.c });
  if (!upstream) return new Response("upstream unavailable", { status: 502 });
  const carried = upstream.cookies ?? tok.c;
  const out = rewriteHlsManifest(upstream.text, upstream.finalUrl, tok.r, carried);
  return new Response(out, {
    headers: {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": "public, max-age=30",
      "Access-Control-Allow-Origin": "*",
      ...(carried ? { "X-Upstream-Cookies": carried } : {}),
    },
  });
}
