import { Agent, ProxyAgent, fetch as undiciFetch, type Dispatcher } from 'undici';

export type EgressVia = 'jina' | 'relay' | 'proxy' | 'direct';

export interface UpstreamTextOptions {
  referer: string;
  cookie?: string;
  isApi?: boolean;
  isManifest?: boolean;
  family?: 4 | 6;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface UpstreamTextResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  text?: string;
  cookies?: string[];
  via: EgressVia | null;
}

export interface EgressProbeEntry {
  ok: boolean;
  status: number;
  latencyMs: number;
  configured: boolean;
  error?: string;
}

interface HealthState {
  failures: number;
  cooldownUntil: number;
}

const MIN_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 15 * 60_000;
const DEFAULT_TIMEOUT_MS = 45_000;
const PROBE_TIMEOUT_MS = 45_000;

const healthMap = new Map<EgressVia, HealthState>();
const directAgents = new Map<number, Agent>();
const proxyAgents = new Map<string, ProxyAgent>();

let proxyCursor = 0;
let proxyStickyCount = 0;

const DESKTOP_PROFILES = [
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
    secChUa: '"Not(A:Brand";v="99", "Google Chrome";v="133", "Chromium";v="133"',
    platform: '"Windows"',
  },
  {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 Edg/132.0.0.0',
    secChUa: '"Not A(Brand";v="8", "Chromium";v="132", "Microsoft Edge";v="132"',
    platform: '"Windows"',
  },
  {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
    secChUa: '"Not(A:Brand";v="99", "Google Chrome";v="133", "Chromium";v="133"',
    platform: '"macOS"',
  },
  {
    ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
    secChUa: '"Not A(Brand";v="8", "Chromium";v="132", "Google Chrome";v="132"',
    platform: '"Linux"',
  },
];

function getEgressHosts(): string[] {
  const raw = process.env.EGRESS_HOSTS ?? 'vidly.pro';
  return raw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function isEgressHost(urlStr: string): boolean {
  try {
    const hostname = new URL(urlStr).hostname.toLowerCase();
    return getEgressHosts().some(
      (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

function getProxyUrls(): string[] {
  const raw = process.env.PROXY_URLS ?? '';
  return raw
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
}

function getProxyStickyLimit(): number {
  const parsed = Number.parseInt(process.env.PROXY_STICKY ?? '4', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 4;
}

function getDirectAgent(family?: 4 | 6): Agent {
  const key = family ?? 0;
  let agent = directAgents.get(key);
  if (!agent) {
    agent = new Agent(family ? { connect: { family } } : undefined);
    directAgents.set(key, agent);
  }
  return agent;
}

function getProxyAgent(proxyUrl: string): ProxyAgent {
  let agent = proxyAgents.get(proxyUrl);
  if (!agent) {
    agent = new ProxyAgent(proxyUrl);
    proxyAgents.set(proxyUrl, agent);
  }
  return agent;
}

function pickProxyUrl(urls: string[]): string {
  const limit = getProxyStickyLimit();
  if (proxyStickyCount >= limit) {
    proxyCursor = (proxyCursor + 1) % urls.length;
    proxyStickyCount = 0;
  }
  const chosen = urls[proxyCursor % urls.length];
  proxyStickyCount += 1;
  return chosen;
}

function rotateProxyOnFailure(urls: string[]): void {
  if (urls.length <= 1) return;
  proxyCursor = (proxyCursor + 1) % urls.length;
  proxyStickyCount = 0;
}

function recordSuccess(via: EgressVia): void {
  healthMap.set(via, { failures: 0, cooldownUntil: 0 });
}

function recordFailure(via: EgressVia): void {
  const prev = healthMap.get(via) ?? { failures: 0, cooldownUntil: 0 };
  const failures = prev.failures + 1;
  const cooldownMs = Math.min(MIN_COOLDOWN_MS * 2 ** (failures - 1), MAX_COOLDOWN_MS);
  healthMap.set(via, { failures, cooldownUntil: Date.now() + cooldownMs });
}

function isJinaEnabled(): boolean {
  if (process.env.JINA === '0') return false;
  return process.env.JINA === '1' || Boolean(process.env.VERCEL);
}

function isCloudflareBlockHtml(text: string): boolean {
  return (
    text.includes('Attention Required! | Cloudflare') ||
    text.includes('Sorry, you have been blocked') ||
    text.includes('<title>Just a moment...</title>')
  );
}

function needsEgressChain(urlStr: string): boolean {
  try {
    const hostname = new URL(urlStr).hostname.toLowerCase();
    const mediaCdn = process.env.MEDIA_CDN_HOST?.trim().toLowerCase();
    if (mediaCdn && (hostname === mediaCdn || hostname.endsWith(`.${mediaCdn}`))) return true;
    return isEgressHost(urlStr);
  } catch { return false; }
}

function buildChain(urlStr: string, options: UpstreamTextOptions): EgressVia[] {
  if (!needsEgressChain(urlStr)) {
    return ['direct'];
  }

  const candidates: EgressVia[] = [];
  if (isJinaEnabled()) candidates.push('jina');
  if (process.env.RELAY_URL?.trim()) candidates.push('relay');
  if (getProxyUrls().length > 0) candidates.push('proxy');

  const now = Date.now();
  const healthy: EgressVia[] = [];
  const cooling: EgressVia[] = [];

  for (const via of candidates) {
    const state = healthMap.get(via);
    if (state && state.cooldownUntil > now) {
      cooling.push(via);
    } else {
      healthy.push(via);
    }
  }

  // Healthy routes first, then cooled-down routes if needed, always direct last.
  return [...healthy, ...cooling, 'direct'];
}

function buildBrowserHeaders(options: UpstreamTextOptions): Record<string, string> {
  const profile = DESKTOP_PROFILES[Math.floor(Math.random() * DESKTOP_PROFILES.length)];
  let origin = '';
  try {
    origin = new URL(options.referer).origin;
  } catch {
    origin = options.referer;
  }

  let accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  let secFetchMode = 'navigate';
  let secFetchDest = 'document';

  if (options.isApi) {
    accept = 'application/json, text/plain, */*';
    secFetchMode = 'cors';
    secFetchDest = 'empty';
  } else if (options.isManifest) {
    accept = 'application/vnd.apple.mpegurl, application/x-mpegurl, */*';
    secFetchMode = 'cors';
    secFetchDest = 'empty';
  }

  const headers: Record<string, string> = {
    'user-agent': profile.ua,
    accept,
    'accept-language': 'en-US,en;q=0.9',
    'accept-encoding': 'gzip, deflate, br',
    referer: options.referer,
    origin,
    'sec-ch-ua': profile.secChUa,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': profile.platform,
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': secFetchMode,
    'sec-fetch-dest': secFetchDest,
  };

  if (options.cookie) {
    headers.cookie = options.cookie;
  }

  return headers;
}

function createLinkedAbort(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

export function cookieHeaderFrom(setCookies: string[]): string {
  return setCookies
    .map((entry) => entry.split(';', 1)[0]?.trim() ?? '')
    .filter(Boolean)
    .join('; ');
}

async function fetchViaJina(input: string, signal: AbortSignal, isApi?: boolean): Promise<UpstreamTextResult | null> {
  const jinaUrl = `https://r.jina.ai/${input}`;
  const returnFormat = isApi ? 'text' : 'html';
  const res = await undiciFetch(jinaUrl, {
    method: 'GET',
    dispatcher: getDirectAgent(),
    headers: {
      'x-return-format': returnFormat,
      'x-no-cache': 'true',
      accept: isApi ? 'text/plain' : 'text/html',
    },
    redirect: 'follow',
    signal,
  });

  let text = await res.text();
  if (isCloudflareBlockHtml(text)) {
    return { ok: false, status: 403, finalUrl: input, via: 'jina' };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, finalUrl: input, via: 'jina' };
  }

  if (isApi) {
    const bodyStart = text.search(/[{["v#]/);
    if (bodyStart > 0) text = text.slice(bodyStart);
  }

  return {
    ok: true,
    status: res.status,
    finalUrl: input,
    text,
    via: 'jina',
  };
}

async function fetchViaRelay(input: string, signal: AbortSignal): Promise<UpstreamTextResult | null> {
  const relayBase = process.env.RELAY_URL?.trim();
  if (!relayBase) return null;

  const target = new URL(relayBase);
  target.searchParams.set('u', input);

  const res = await undiciFetch(target.toString(), {
    method: 'GET',
    dispatcher: getDirectAgent(),
    headers: { accept: 'application/json' },
    redirect: 'follow',
    signal,
  });

  if (!res.ok) return null;
  const payload = (await res.json()) as { status?: unknown; body?: unknown };
  if (typeof payload.status !== 'number' || typeof payload.body !== 'string') {
    return null;
  }

  const ok = payload.status >= 200 && payload.status < 300;
  if (!ok) return null;

  return {
    ok: true,
    status: payload.status,
    finalUrl: input,
    text: payload.body,
    via: 'relay',
  };
}

async function fetchViaDispatcher(
  input: string,
  options: UpstreamTextOptions,
  via: 'proxy' | 'direct',
  dispatcher: Dispatcher,
  signal: AbortSignal
): Promise<UpstreamTextResult | null> {
  const res = await undiciFetch(input, {
    method: 'GET',
    dispatcher,
    headers: buildBrowserHeaders(options),
    redirect: 'follow',
    signal,
  });

  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const text = await res.text();
  if (isCloudflareBlockHtml(text)) {
    return { ok: false, status: 403, finalUrl: res.url || input, via };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, finalUrl: res.url || input, via };
  }

  return {
    ok: true,
    status: res.status,
    finalUrl: res.url || input,
    text,
    cookies: cookies.length > 0 ? cookies : undefined,
    via,
  };
}

async function attemptVia(
  via: EgressVia,
  input: string,
  options: UpstreamTextOptions,
  signal: AbortSignal
): Promise<UpstreamTextResult | null> {
  if (via === 'jina') {
    return fetchViaJina(input, signal, options.isApi || options.isManifest);
  }
  if (via === 'relay') {
    return fetchViaRelay(input, signal);
  }
  if (via === 'proxy') {
    const urls = getProxyUrls();
    if (urls.length === 0) return null;
    const proxyUrl = pickProxyUrl(urls);
    const res = await fetchViaDispatcher(input, options, 'proxy', getProxyAgent(proxyUrl), signal);
    if (!res || !res.ok) rotateProxyOnFailure(urls);
    return res;
  }
  return fetchViaDispatcher(input, options, 'direct', getDirectAgent(options.family), signal);
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isRetryableFailure(result: UpstreamTextResult | null): boolean {
  if (!result) return true;
  return result.status >= 500 || result.status === 429;
}

export async function fetchUpstreamTextViaNode(
  input: string,
  options: UpstreamTextOptions
): Promise<UpstreamTextResult | null> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const chain = buildChain(input, options);

  for (const via of chain) {
    if (options.signal?.aborted) return null;

    const { signal, cleanup } = createLinkedAbort(timeoutMs, options.signal);
    try {
      let result: UpstreamTextResult | null = null;
      try {
        result = await attemptVia(via, input, options, signal);
      } catch {
        result = null;
      }
      if (result && result.ok) {
        recordSuccess(via);
        return result;
      }

      // Fast 5xx/502/429 or transient socket error: retry once with jitter within the same budget.
      if (isRetryableFailure(result) && !signal.aborted && !options.signal?.aborted) {
        const jitterMs = 300 + Math.floor(Math.random() * 500);
        await sleepWithSignal(jitterMs, signal);
        if (!signal.aborted && !options.signal?.aborted) {
          const retry = await attemptVia(via, input, options, signal).catch(() => null);
          if (retry && retry.ok) {
            recordSuccess(via);
            return retry;
          }
        }
      }

      recordFailure(via);
    } catch {
      recordFailure(via);
    } finally {
      cleanup();
    }
  }

  return null;
}

async function probeOne(
  via: 'direct' | 'jina' | 'proxy',
  targetUrl: string,
  configured: boolean
): Promise<EgressProbeEntry> {
  if (!configured) {
    return { ok: false, status: 0, latencyMs: 0, configured: false, error: 'not configured' };
  }

  const start = Date.now();
  const { signal, cleanup } = createLinkedAbort(PROBE_TIMEOUT_MS);
  try {
    if (via === 'jina') {
      const res = await undiciFetch(`https://r.jina.ai/${targetUrl}`, {
        method: 'GET',
        dispatcher: getDirectAgent(),
        headers: {
          'x-return-format': 'html',
          'x-no-cache': 'true',
          accept: 'text/html',
        },
        redirect: 'follow',
        signal,
      });
      const text = await res.text();
      const blocked = isCloudflareBlockHtml(text);
      return {
        ok: res.ok && !blocked,
        status: blocked ? 403 : res.status,
        latencyMs: Date.now() - start,
        configured: true,
        ...(blocked ? { error: 'cloudflare blocked via jina' } : {}),
      };
    }

    if (via === 'proxy') {
      const urls = getProxyUrls();
      const res = await undiciFetch(targetUrl, {
        method: 'GET',
        dispatcher: getProxyAgent(urls[0]),
        headers: buildBrowserHeaders({ referer: 'https://vidly.pro/' }),
        redirect: 'follow',
        signal,
      });
      await res.arrayBuffer();
      return {
        ok: res.ok,
        status: res.status,
        latencyMs: Date.now() - start,
        configured: true,
      };
    }

    const res = await undiciFetch(targetUrl, {
      method: 'GET',
      dispatcher: getDirectAgent(),
      headers: buildBrowserHeaders({ referer: 'https://vidly.pro/' }),
      redirect: 'follow',
      signal,
    });
    await res.arrayBuffer();
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - start,
      configured: true,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      configured: true,
      error: err instanceof Error ? err.message : 'probe failed',
    };
  } finally {
    cleanup();
  }
}

export async function probeEgress(): Promise<{
  direct: EgressProbeEntry;
  jina: EgressProbeEntry;
  proxy: EgressProbeEntry;
}> {
  const targetUrl = 'https://vidly.pro/';
  const jinaConfigured = isJinaEnabled();
  const proxyConfigured = getProxyUrls().length > 0;

  const [direct, jina, proxy] = await Promise.all([
    probeOne('direct', targetUrl, true),
    probeOne('jina', targetUrl, jinaConfigured),
    probeOne('proxy', targetUrl, proxyConfigured),
  ]);

  return { direct, jina, proxy };
}
