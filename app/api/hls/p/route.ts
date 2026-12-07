import { NextRequest } from "next/server";
import { fetchUpstreamText, getMediaReferer, rewriteHlsManifest, verifyHlsToken } from "@/lib/hls-proxy";

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });
  let tok: { u: string; k: string; r?: string };
  try { tok = verifyHlsToken(t) }
  catch { return new Response("bad token", { status: 401 }) }
  const referer = tok.r || getMediaReferer();
  const upstream = await fetchUpstreamText(tok.u, referer, 10_000, req.signal, { isManifest: true });
  if (!upstream) return new Response("upstream unavailable", { status: 502 });
  const out = rewriteHlsManifest(upstream.text, upstream.finalUrl, tok.r);
  return new Response(out, {
    headers: {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": "public, max-age=30",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
