// app/api/hls/route.ts
import { NextRequest } from 'next/server';

export const maxDuration = 300;

const REF = 'https://vidly.pro/';
const BASE = '/api/hls?u=';
const HOSTS = new Set(['img.rousav.tech', 'vidly.pro']);

function rewrite(body: string, base: string) {
  const wrap = (u: string) => BASE + encodeURIComponent(new URL(u, base).href);
  return body.split('\n').map(l => {
    const line = l.trim();
    if (!line) return line;
    if (line.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${wrap(u)}"`);
    return wrap(line);
  }).join('\n');
}

export async function GET(req: NextRequest) {
  const target = req.nextUrl.searchParams.get('u');
  if (!target) return new Response('missing u', { status: 400 });
  if (!HOSTS.has(new URL(target).hostname)) return new Response('host not allowed', { status: 403 });

  const up = await fetch(target, {
    headers: {
      Referer: REF,
      Origin: new URL(REF).origin,
      'User-Agent': req.headers.get('user-agent') ?? 'Mozilla/5.0',
      Accept: '*/*',
      ...(req.headers.get('range') ? { Range: req.headers.get('range')! } : {}),
    },
    redirect: 'follow',
  });

  const h = new Headers();
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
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

  h.set('Cache-Control', 'public, max-age=31536000, immutable');
  return new Response(up.body, { status: up.status, headers: h });
}

export const HEAD = GET;