// lib/egress.ts
const EGRESS_HOSTS = new Set(['vidly.pro']);

const RELAY = process.env.EGRESS_RELAY;   // https://relay.you.workers.dev/?u=
const JINA = 'https://r.jina.ai/';
const TTL = 5 * 60_000;

type Hit = { at: number; status: number; headers: Headers; body: string };
const cache = new Map<string, Hit>();
const inflight = new Map<string, Promise<Hit>>();

const H = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://vidly.pro/',
};

async function read(r: Response): Promise<Hit> {
  return { at: Date.now(), status: r.status, headers: r.headers, body: await r.text() };
}

async function attempt(url: string): Promise<Hit> {
  let last: Hit | null = null;

  const direct = await fetch(url, { headers: H, redirect: 'follow', signal: AbortSignal.timeout(8_000) })
    .then(read)
    .catch(() => null);
  if (direct?.status && direct.status < 400) return direct;
  if (direct) last = direct;

  if (RELAY) {
    const r = await fetch(RELAY + encodeURIComponent(url), { signal: AbortSignal.timeout(10_000) })
      .then(read)
      .catch(() => null);
    if (r && r.status < 400) return r;
  }

  const j = await fetch(JINA + url, {
    headers: { 'X-Return-Format': 'html', 'X-Timeout': '20' },
    signal: AbortSignal.timeout(25_000),
  })
    .then(read)
    .catch(() => null);
  if (j && j.status < 400) return j;

  if (last) return last;
  throw new Error('egress exhausted: ' + url);
}

export async function egressFetch(url: string): Promise<Hit> {
  if (!EGRESS_HOSTS.has(new URL(url).hostname)) {
    return fetch(url, { headers: H, redirect: 'follow', signal: AbortSignal.timeout(8_000) }).then(read);
  }

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit;

  let p = inflight.get(url);
  if (!p) {
    p = attempt(url).finally(() => inflight.delete(url));
    inflight.set(url, p);
  }
  const out = await p;
  if (out.status < 400) cache.set(url, out);
  return out;
}