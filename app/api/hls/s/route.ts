import { NextRequest } from "next/server";
import { getHlsProxyBaseUrl, getMediaReferer, PROXY_CHROME_UA, PROXY_CLIENT_HINTS, verifyHlsToken } from "@/lib/hls-proxy";

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });

  const workerBase = getHlsProxyBaseUrl();
  if (workerBase && process.env.VERCEL && req.nextUrl.searchParams.get("d") !== "1") {
    return Response.redirect(`${workerBase}/api/hls/s?t=${encodeURIComponent(t)}`, 307);
  }

  let tok: { u: string; k: string; r?: string; c?: string };
  try {
    tok = verifyHlsToken(t);
  } catch {
    return new Response("bad token", { status: 401 });
  }

  const referer = tok.r || getMediaReferer();
  const headers: Record<string, string> = {
    ...PROXY_CLIENT_HINTS,
    Referer: referer,
    Origin: new URL(referer).origin,
    "User-Agent": PROXY_CHROME_UA,
    Accept: "*/*",
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Dest": "empty",
  };
  const range = req.headers.get("range");
  if (range) headers.Range = range;
  if (tok.c) headers.Cookie = tok.c;

  let up: Response;
  try {
    up = await fetch(tok.u, {
      headers,
      cache: "no-store",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(15_000)]),
    });
  } catch {
    return new Response("upstream timeout", { status: 502 });
  }
  if (!up.ok && up.status !== 206) return new Response(`upstream ${up.status}`, { status: 502 });

  const outHeaders = new Headers({
    "Content-Type": up.headers.get("content-type") ?? "video/mp2t",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
  });
  const acceptRanges = up.headers.get("accept-ranges");
  if (acceptRanges) outHeaders.set("Accept-Ranges", acceptRanges);
  const contentRange = up.headers.get("content-range");
  if (contentRange) outHeaders.set("Content-Range", contentRange);
  const contentLength = up.headers.get("content-length");
  if (contentLength) outHeaders.set("Content-Length", contentLength);
  return new Response(up.body, { status: up.status, headers: outHeaders });
}
