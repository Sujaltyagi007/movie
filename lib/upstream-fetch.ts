import { Agent, request as httpsRequest } from "node:https";
import type { IncomingMessage } from "node:http";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

export const PROXY_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CLIENT_HINTS: Readonly<Record<string, string>> = {
  "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
};

const AGENTS: Record<4 | 6, Agent> = {
  4: new Agent({ family: 4, keepAlive: true, maxSockets: 8 }),
  6: new Agent({ family: 6, keepAlive: true, maxSockets: 8 }),
};

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_HOPS = 5;

export type UpstreamTextResult = {
  readonly ok: boolean;
  readonly status: number;
  readonly finalUrl: string;
  readonly text?: string;
  readonly cookies?: string;
};

export type UpstreamTextOptions = {
  readonly referer: string;
  readonly cookie?: string;
  readonly isApi?: boolean;
  readonly isManifest?: boolean;
  readonly family?: 4 | 6;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
};

function buildHeaders(o: UpstreamTextOptions): Record<string, string> {
  const cors = Boolean(o.isApi || o.isManifest);
  const headers: Record<string, string> = {
    "user-agent": PROXY_UA,
    ...CLIENT_HINTS,
    accept: cors ? "*/*" : "text/html,application/xhtml+xml,*/*;q=0.8",
    "accept-language": "en-US,en;q=0.9",
    "accept-encoding": "gzip, deflate, br",
    referer: o.referer,
    origin: new URL(o.referer).origin,
    "sec-fetch-site": o.isApi ? "same-origin" : o.isManifest ? "cross-site" : "none",
    "sec-fetch-mode": cors ? "cors" : "navigate",
    "sec-fetch-dest": cors ? "empty" : "document",
  };
  if (!cors) headers["sec-fetch-user"] = "?1";
  if (o.cookie) headers.cookie = o.cookie;
  return headers;
}

function decode(res: IncomingMessage): Readable {
  const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
  if (enc.includes("br")) return res.pipe(createBrotliDecompress());
  if (enc.includes("gzip")) return res.pipe(createGunzip());
  if (enc.includes("deflate")) return res.pipe(createInflate());
  return res;
}

function readAll(stream: Readable): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        stream.destroy();
        reject(new Error("body too large"));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", reject);
  });
}

function mergeCookies(existing: string | undefined, incoming: readonly string[]): string {
  const jar = new Map<string, string>();
  for (const raw of [...(existing ? existing.split(";") : []), ...incoming]) {
    const pair = raw.trim();
    const eq = pair.indexOf("=");
    if (eq > 0) jar.set(pair.slice(0, eq), pair);
  }
  return [...jar.values()].join("; ");
}

function once(url: string, o: UpstreamTextOptions): Promise<IncomingMessage | null> {
  return new Promise((resolve) => {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return resolve(null);
    }
    if (target.protocol !== "https:") return resolve(null);

    const req = httpsRequest(
      {
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: "GET",
        agent: AGENTS[o.family ?? 4],
        headers: buildHeaders(o),
      },
      (res) => resolve(res),
    );

    req.setTimeout(o.timeoutMs ?? 10_000, () => req.destroy(new Error("timeout")));
    req.on("error", () => resolve(null));
    if (o.signal) {
      if (o.signal.aborted) {
        req.destroy();
        resolve(null);
      } else {
        o.signal.addEventListener("abort", () => req.destroy(new Error("aborted")), { once: true });
      }
    }
    req.end();
  });
}

export async function fetchUpstreamTextViaNode(
  input: string,
  options: UpstreamTextOptions,
): Promise<UpstreamTextResult | null> {
  let current = input;
  let cookie = options.cookie;

  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    const res = await once(current, { ...options, cookie });
    if (!res) return null;

    const status = res.statusCode ?? 0;
    const location = res.headers.location;

    if (status >= 300 && status < 400 && location) {
      res.resume();
      try {
        current = new URL(location, current).toString();
      } catch {
        return null;
      }
      continue;
    }

    const setCookies = (res.headers["set-cookie"] ?? [])
      .map((raw) => raw.split(";")[0]?.trim() ?? "")
      .filter((pair) => pair.includes("="));
    if (setCookies.length > 0) cookie = mergeCookies(cookie, setCookies);

    const ok = status >= 200 && status < 300;
    const text = ok ? await readAll(decode(res)) : (res.resume(), undefined);

    return {
      ok,
      status,
      finalUrl: current,
      ...(text !== undefined ? { text } : {}),
      ...(cookie ? { cookies: cookie } : {}),
    };
  }

  return null;
}