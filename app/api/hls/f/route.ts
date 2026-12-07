import { NextRequest } from "next/server";
import { fetchUpstreamTextViaNode } from "@/lib/upstream-fetch";
import { getMediaReferer, verifyHlsToken, type HlsTokenPayload } from "@/lib/hls-proxy";

export const runtime = "nodejs";
export const maxDuration = 20;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "X-Final-Url, X-Upstream-Cookies, Content-Type",
  "Cache-Control": "no-store",
};

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400, headers: CORS });

  let tok: HlsTokenPayload;
  try {
    tok = verifyHlsToken(t);
  } catch {
    return new Response("bad token", { status: 401, headers: CORS });
  }

  const upstreamUrl = new URL(tok.u);
  if (upstreamUrl.protocol !== "https:") return new Response("bad upstream", { status: 400, headers: CORS });

  const res = await fetchUpstreamTextViaNode(tok.u, {
    referer: tok.r ?? getMediaReferer(),
    cookie: tok.c,
    isApi: tok.a === 1,
    isManifest: true,
    family: 4,
    timeoutMs: 10_000,
    signal: req.signal,
  });

  if (!res) return new Response("upstream unavailable", { status: 502, headers: CORS });
  if (!res.ok) return new Response(`upstream ${res.status}`, { status: res.status, headers: CORS });

  return new Response(res.text ?? "", {
    status: 200,
    headers: {
      ...CORS,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Final-Url": res.finalUrl,
      ...(res.cookies ? { "X-Upstream-Cookies": res.cookies } : {}),
    },
  });
}