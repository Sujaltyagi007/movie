import { NextRequest } from "next/server";
import { fetchUpstreamText, getMediaReferer, rewriteHlsManifest, verifyHlsToken } from "@/lib/hls-proxy";

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });

  let tok: { u: string; k: string };
  try {
    tok = verifyHlsToken(t);
  } catch {
    return new Response("bad token", { status: 401 });
  }

  const upstream = await fetchUpstreamText(tok.u, getMediaReferer(), 10_000, req.signal);
  if (!upstream) return new Response("upstream unavailable", { status: 502 });

  const out = rewriteHlsManifest(upstream.text, upstream.finalUrl);

  return new Response(out, {
    headers: {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": "public, max-age=30",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
