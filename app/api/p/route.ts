import { NextRequest } from 'next/server';
import { Agent, fetch as undiciFetch } from 'undici';

export const maxDuration = 60;

const REF = 'https://vidly.pro/';
const BASE = '/api/p?u=';
const ALLOWED_HOST_SUFFIXES = ['img.rousav.tech', 'api.rousav.tech', 'vidly.pro', 'streamrip.fun'];

const proxyAgent = new Agent({
    connections: 32,
    pipelining: 1,
    keepAliveTimeout: 30_000,
    keepAliveMaxTimeout: 60_000,
    headersTimeout: 10_000,
    bodyTimeout: 20_000,
    connect: { family: 4, timeout: 8_000 },
});

function isAllowedHost(hostname: string): boolean {
    const host = hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

function rewrite(body: string, base: string): string {
    const wrap = (u: string) => BASE + encodeURIComponent(new URL(u, base).href);
    return body.split('\n').map((l) => {
        const line = l.trim();
        if (!line) return line;
        if (line.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${wrap(u)}"`);
        return wrap(line);
    }).join('\n');
}

export async function GET(req: NextRequest) {
    const target = req.nextUrl.searchParams.get('u');
    if (!target) return new Response('missing u', { status: 400 });

    let parsed: URL;
    try { parsed = new URL(target) }
    catch { return new Response('invalid u', { status: 400 }) }
    if (!isAllowedHost(parsed.hostname)) { return new Response('host not allowed', { status: 403 }) }

    let up: Awaited<ReturnType<typeof undiciFetch>>;
    try {
        up = await undiciFetch(target, {
            dispatcher: proxyAgent,
            headers: {
                Referer: REF,
                Origin: new URL(REF).origin,
                'User-Agent': req.headers.get('user-agent') ?? 'Mozilla/5.0',
                Accept: '*/*',
                ...(req.headers.get('range') ? { Range: req.headers.get('range')! } : {}),
            },
            redirect: 'follow',
            signal: req.signal,
        });
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'upstream fetch failed';
        return new Response(msg, { status: 502 });
    }

    const h = new Headers();
    for (const k of ['content-type', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
        const v = up.headers.get(k);
        if (v) h.set(k, v);
    }
    h.set('Access-Control-Allow-Origin', '*');
    h.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

    if (/mpegurl|m3u8/i.test(up.headers.get('content-type') ?? '') || target.includes('.m3u8')) {
        const body = rewrite(await up.text(), up.url || target);
        h.delete('content-length');
        h.set('Cache-Control', 'public, max-age=5');
        return new Response(body, { status: up.status, headers: h });
    }

    const contentLength = up.headers.get('content-length');
    if (contentLength) h.set('content-length', contentLength);
    const isCacheableSegment = up.status === 200 || up.status === 206;
    h.set('Cache-Control', isCacheableSegment ? 'public, max-age=31536000, immutable' : 'public, max-age=5');
    return new Response(up.body as ReadableStream<Uint8Array> | null, { status: up.status, headers: h });
}

export const HEAD = GET;
