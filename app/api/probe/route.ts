export const maxDuration = 60;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function H(referer: string, withOrigin: boolean) {
  const h: Record<string, string> = {
    "user-agent": UA, accept: "*/*", "accept-language": "en-US,en;q=0.9",
    referer, "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
  };
  if (withOrigin) h.origin = new URL(referer).origin;
  return h;
}

async function raw(url: string, referer: string, withOrigin: boolean) {
  try {
    const r = await fetch(url, { headers: H(referer, withOrigin), cache: "no-store" });
    const body = await r.text();
    return {
      status: r.status, cf: r.headers.get("cf-mitigated"),
      server: r.headers.get("server"), bytes: body.length,
      isM3u8: body.includes("#EXTM3U"), head: body.slice(0, 200),
    };
  } catch (e) { return { status: 0, err: e instanceof Error ? e.message : "err" }; }
}

export async function GET() {
  const out: object[] = [];

  // Step 1: resolve via vidbolt
  const resolveUrl = "https://vidbolt.xyz/api/resolve?type=movie&id=550";
  const resolveReferer = "https://vidbolt.xyz/movie/550";
  const resolve = await raw(resolveUrl, resolveReferer, true);

  let manifest: string | null = null;
  try {
    const r2 = await fetch(resolveUrl, { headers: H(resolveReferer, true), cache: "no-store" });
    const j = await r2.json() as { stream?: { sources?: { url?: string }[] } };
    manifest = j?.stream?.sources?.[0]?.url ?? null;
  } catch {}
  out.push({ step: "resolve", status: resolve.status, cf: resolve.cf, manifest: manifest?.slice(0, 90) ?? null, head: resolve.head });

  if (manifest) {
    out.push({ step: "cdn_no_origin", ...(await raw(manifest, "https://vidbolt.xyz/movie/550", false)) });
    out.push({ step: "cdn_with_origin", ...(await raw(manifest, "https://vidbolt.xyz/movie/550", true)) });
    out.push({ step: "cdn_videly_referer", ...(await raw(manifest, "https://videly.pro/movie/550", true)) });
  }

  return Response.json({ out }, { headers: { "cache-control": "no-store" } });
}
