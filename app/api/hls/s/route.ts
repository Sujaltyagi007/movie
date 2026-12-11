import { NextRequest } from "next/server";
import { Agent, fetch as undiciFetch } from "undici";
import { getMediaReferer, PROXY_CHROME_UA, PROXY_CLIENT_HINTS, verifyHlsToken } from "@/lib/hls-proxy";

export const maxDuration = 60;

const segmentAgent = new Agent({
  connections: 32,
  pipelining: 1,
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 60_000,
  headersTimeout: 12_000,
  bodyTimeout: 30_000,
  connect: { family: 4, timeout: 6_000 },
});

export async function GET(req: NextRequest) {
  const t = req.nextUrl.searchParams.get("t");
  if (!t) return new Response("missing token", { status: 400 });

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

  let up: Awaited<ReturnType<typeof undiciFetch>> | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (req.signal.aborted) return new Response("aborted", { status: 499 });
    try {
      up = await undiciFetch(tok.u, {
        dispatcher: segmentAgent,
        headers,
        redirect: "follow",
        signal: req.signal,
      });
      break;
    } catch {
      if (attempt === 1 || req.signal.aborted) {
        return new Response("upstream timeout", { status: 502 });
      }
    }
  }
  if (!up || (!up.ok && up.status !== 206)) {
    return new Response(`upstream ${up?.status ?? 502}`, { status: 502 });
  }

  const outHeaders = new Headers({
    "Content-Type": up.headers.get("content-type") ?? "video/mp2t",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
  });
  const acceptRanges = up.headers.get("accept-ranges");
  if (acceptRanges) outHeaders.set("Accept-Ranges", acceptRanges);
  const contentRange = up.headers.get("content-range");
  if (contentRange) outHeaders.set("Content-Range", contentRange);
  const contentLength = up.headers.get("content-length");
  if (contentLength) outHeaders.set("Content-Length", contentLength);
  return new Response(up.body as ReadableStream<Uint8Array> | null, { status: up.status, headers: outHeaders });
}
