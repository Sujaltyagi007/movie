const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CLIENT_HINTS = {
  "Sec-Ch-Ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Ch-Ua-Platform": '"Windows"',
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers":
    "Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Final-Url, X-Upstream-Cookies",
};

function forward(location) {
  return new Response(null, {
    status: 307,
    headers: { ...CORS_HEADERS, Location: location },
  });
}

function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importKey(secret) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

async function signBody(key, body) {
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return toBase64Url(new Uint8Array(sig)).slice(0, 16);
}

async function signToken(key, url, kind, referer, cookie) {
  const payload = { u: url, k: kind, ...(referer ? { r: referer } : {}), ...(cookie ? { c: cookie } : {}) };
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const mac = await signBody(key, body);
  return `${body}.${mac}`;
}

async function verifyToken(key, token) {
  const dot = token.lastIndexOf(".");
  if (dot < 1) throw new Error("bad token");
  const body = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const want = await signBody(key, body);
  if (mac.length !== want.length) throw new Error("bad mac");
  let diff = 0;
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ want.charCodeAt(i);
  if (diff !== 0) throw new Error("bad mac");
  return JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
}

async function rewriteManifest(manifestText, upstreamUrl, workerOrigin, key, referer, cookie) {
  const base = new URL(upstreamUrl);
  const toProxy = async (raw, kind) => {
    const abs = new URL(raw, base).toString();
    const tok = await signToken(key, abs, kind, referer, cookie);
    return `${workerOrigin}${kind === "m" ? "/api/hls/p" : "/api/hls/s"}?t=${tok}`;
  };

  let expectPlaylistUri = false;
  const lines = manifestText.split(/\r?\n/);
  const out = [];

  for (const line of lines) {
    const l = line.trim();
    if (!l) {
      out.push(l);
      continue;
    }
    if (l.startsWith("#EXT-X-STREAM-INF")) {
      expectPlaylistUri = true;
      out.push(l);
      continue;
    }
    if (l.startsWith("#EXT-X-KEY") || l.startsWith("#EXT-X-MAP")) {
      const m = /URI="([^"]+)"/i.exec(l);
      if (m) {
        const proxied = await toProxy(m[1], "s");
        out.push(l.replace(/URI="([^"]+)"/i, `URI="${proxied}"`));
      } else {
        out.push(l);
      }
      continue;
    }
    if (l.startsWith("#EXT-X-MEDIA") || l.startsWith("#EXT-X-I-FRAME-STREAM-INF")) {
      const m = /URI="([^"]+)"/i.exec(l);
      if (m) {
        const proxied = await toProxy(m[1], "m");
        out.push(l.replace(/URI="([^"]+)"/i, `URI="${proxied}"`));
      } else { out.push(l) }
      continue;
    }
    if (l.startsWith("#")) {
      out.push(l);
      continue;
    }
    const isPlaylist = expectPlaylistUri || /\.m3u8(?:$|[?#])/i.test(l);
    expectPlaylistUri = false;
    out.push(await toProxy(l, isPlaylist ? "m" : "s"));
  }

  return out.join("\n");
}

const worker = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") { return new Response(null, { status: 204, headers: CORS_HEADERS }) }
    const secret = (env.HLS_PROXY_SECRET || "").trim();
    const mediaBase = (env.MEDIA_API_URL || "https://vidly.pro").trim().replace(/\/+$/, "");
    if (!secret) return new Response("missing HLS_PROXY_SECRET", { status: 500, headers: CORS_HEADERS });

    const reqUrl = new URL(request.url);
    if (reqUrl.pathname === "/api/hls/resolve") {
      if (reqUrl.searchParams.get("s") !== secret) {
        return new Response("forbidden", { status: 403, headers: CORS_HEADERS });
      }
      const rawUrl = reqUrl.searchParams.get("u");
      if (!rawUrl) return new Response("missing u", { status: 400, headers: CORS_HEADERS });

      let upstreamUrl;
      try {
        upstreamUrl = new URL(rawUrl);
      } catch {
        return new Response("invalid u", { status: 400, headers: CORS_HEADERS });
      }
      if (upstreamUrl.protocol !== "https:" || upstreamUrl.origin !== new URL(mediaBase).origin) {
        return new Response("unsupported upstream", { status: 400, headers: CORS_HEADERS });
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("method not allowed", {
          status: 405,
          headers: { ...CORS_HEADERS, Allow: "GET, HEAD, OPTIONS" },
        });
      }

      const up = await fetch(upstreamUrl.toString(), {
        method: request.method,
        headers: {
          "User-Agent": CHROME_UA,
          ...CLIENT_HINTS,
          Referer: upstreamUrl.toString(),
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
        redirect: "manual",
      });
      return new Response(request.method === "HEAD" ? null : await up.text(), {
        status: up.status,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": up.headers.get("content-type") || "text/plain; charset=utf-8",
          "X-Final-Url": up.url || upstreamUrl.toString(),
        },
      });
    }

    const t = reqUrl.searchParams.get("t");
    if (!t) return new Response("missing token", { status: 400, headers: CORS_HEADERS });

    const key = await importKey(secret);
    let tok;
    try {
      tok = await verifyToken(key, t);
    } catch {
      return new Response("bad token", { status: 401, headers: CORS_HEADERS });
    }

    const referer = tok.r || `${mediaBase}/`;
    const origin = new URL(referer).origin;

    if (reqUrl.pathname === "/api/hls/f") {
      const textBase = (env.TEXT_FALLBACK_BASE || "").trim().replace(/\/+$/, "");
      if (textBase) {
        return forward(`${textBase}/api/hls/f?t=${encodeURIComponent(t)}`);
      }
      const reqHeaders = {
        "User-Agent": CHROME_UA,
        ...CLIENT_HINTS,
        Referer: referer, Origin: origin,
        Accept: tok.a === 1 ? "*/*" : "text/html,application/xhtml+xml,*/*;q=0.8",
      };
      if (tok.a === 1) {
        reqHeaders["Sec-Fetch-Site"] = "same-origin";
        reqHeaders["Sec-Fetch-Mode"] = "cors";
        reqHeaders["Sec-Fetch-Dest"] = "empty";
      }
      if (tok.c) { reqHeaders.Cookie = tok.c }
      const up = await fetch(tok.u, { headers: reqHeaders });
      if (!up.ok) return new Response(`upstream ${up.status}`, { status: up.status, headers: CORS_HEADERS });
      const rawCookies = typeof up.headers.getSetCookie === "function" ? up.headers.getSetCookie() : (up.headers.get("set-cookie") || "").split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/);
      const cookiePairs = [];
      for (const raw of rawCookies) {
        const pair = raw.split(";")[0].trim();
        if (pair && pair.includes("=")) cookiePairs.push(pair);
      }
      const resHeaders = {
        ...CORS_HEADERS,
        "Content-Type": up.headers.get("content-type") || "text/plain; charset=utf-8",
        "X-Final-Url": up.url || tok.u,
      };
      if (cookiePairs.length > 0) resHeaders["X-Upstream-Cookies"] = cookiePairs.join("; ");
      return new Response(await up.text(), { headers: resHeaders });
    }

    if (reqUrl.pathname === "/api/hls/p") {
      const textBase = (env.TEXT_FALLBACK_BASE || "").trim().replace(/\/+$/, "");
      if (textBase) {
        return forward(`${textBase}/api/hls/p?t=${encodeURIComponent(t)}`);
      }
      const pHeaders = {
        "User-Agent": CHROME_UA,
        ...CLIENT_HINTS,
        Referer: referer,
        Origin: origin,
        Accept: "*/*",
        "Sec-Fetch-Site": "cross-site",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty",
      };
      if (tok.c) pHeaders.Cookie = tok.c;
      const up = await fetch(tok.u, { headers: pHeaders });
      if (!up.ok) return new Response("upstream unavailable", { status: 502, headers: CORS_HEADERS });
      const rawCookies = typeof up.headers.getSetCookie === "function" ? up.headers.getSetCookie() : (up.headers.get("set-cookie") || "").split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/);
      const cookiePairs = [];
      for (const raw of rawCookies) {
        const pair = raw.split(";")[0].trim();
        if (pair && pair.includes("=")) cookiePairs.push(pair);
      }
      const carried = cookiePairs.length > 0 ? cookiePairs.join("; ") : tok.c;
      const text = await up.text();
      const rewritten = await rewriteManifest(text, up.url || tok.u, reqUrl.origin, key, tok.r, carried);
      return new Response(rewritten, {
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/vnd.apple.mpegurl",
          "Cache-Control": "public, max-age=30",
        },
      });
    }

    if (reqUrl.pathname === "/api/hls/s") {
      const headers = {
        "User-Agent": CHROME_UA,
        ...CLIENT_HINTS, Referer: referer,
        Origin: origin, Accept: "*/*",
        "Sec-Fetch-Site": "cross-site",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty",
      };
      const range = request.headers.get("range");
      if (range) headers.Range = range;
      if (tok.c) headers.Cookie = tok.c;

      const up = await fetch(tok.u, { headers });
      if (!up.ok && up.status !== 206) {
        const textBase = (env.TEXT_FALLBACK_BASE || "").trim().replace(/\/+$/, "");
        if (textBase) {
          return forward(`${textBase}/api/hls/s?t=${encodeURIComponent(t)}&d=1`);
        }
        return new Response(`upstream ${up.status}`, { status: 502, headers: CORS_HEADERS });
      }
      const outHeaders = new Headers({
        ...CORS_HEADERS,
        "Content-Type": up.headers.get("content-type") || "video/mp2t",
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      for (const h of ["accept-ranges", "content-range", "content-length"]) {
        const v = up.headers.get(h);
        if (v) outHeaders.set(h, v);
      }
      return new Response(up.body, { status: up.status, headers: outHeaders });
    }

    return new Response("not found", { status: 404, headers: CORS_HEADERS });
  },
};

export default worker;
