import { NextRequest } from "next/server";
import { getMediaReferer } from "@/lib/hls-proxy";
import { fetchUpstreamTextViaNode } from "@/lib/upstream-fetch";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const secret = process.env.HLS_PROXY_SECRET?.trim();
  if (!secret || req.nextUrl.searchParams.get("s") !== secret) return new Response("forbidden", { status: 403 });

  const u = req.nextUrl.searchParams.get("u");
  if (!u) return new Response("missing u", { status: 400 });

  const run = async (family: 4 | 6) => {
    const r = await fetchUpstreamTextViaNode(u, {
      referer: getMediaReferer(),
      family,
      timeoutMs: 12_000,
      signal: req.signal,
    });
    return { family, status: r?.status ?? 0, ok: r?.ok ?? false, head: (r?.text ?? "").slice(0, 160).replace(/\s+/g, " ") };
  };

  const [v4, v6] = await Promise.all([run(4), run(6)]);
  return Response.json({ v4, v6, vercel: Boolean(process.env.VERCEL) });
}