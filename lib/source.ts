import { egressFetch } from './egress';

const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; url: string }>();
const inflight = new Map<string, Promise<string>>();

const key = (id: number, s?: number, e?: number) => `${id}:${s ?? '-'}:${e ?? '-'}`;
const pageUrl = (id: number, s?: number, e?: number) => {
    const base = process.env.MEDIA_API_URL?.replace(/\/+$/, '');
    if (!base) throw new Error('MEDIA_API_URL is not set');
    return s == null || e == null ? `${base}/${id}` : `${base}/tv/${id}/${s}/${e}`;
};

function extract(body: string, base: string): string | null {
    const flat = body.replace(/\\\//g, '/');
    const hits = flat.match(/https?:\/\/[^"'\s\\<>]+\.m3u8[^"'\s\\<>]*/g);
    if (!hits?.length) return null;
    const pick = hits.find(u => /master/i.test(u)) ?? hits[0];
    return new URL(pick, base).href;
}

export async function resolveSource(id: number, s?: number, e?: number): Promise<string> {
    const k = key(id, s, e);
    const hit = cache.get(k);
    if (hit && Date.now() - hit.at < TTL) return hit.url;

    let p = inflight.get(k);
    if (!p) {
        p = (async () => {
            const page = await egressFetch(pageUrl(id, s, e));
            if (page.status >= 400) throw new Error(`page ${page.status}`);
            const url = extract(page.body, pageUrl(id, s, e));
            if (!url) throw new Error('no m3u8 in page');
            cache.set(k, { at: Date.now(), url });
            return url;
        })().finally(() => inflight.delete(k));
        inflight.set(k, p);
    }
    return p;
}

export function invalidate(id: number, s?: number, e?: number) {
    cache.delete(key(id, s, e));
}