export function mediaApiUrl(path: string): URL {
  return new URL(path.replace(/^\/+/, ""), "https://example.invalid/");
}

export function mediaReferer(): string {
  return "https://example.invalid/";
}

export async function fetchMediaText(_url: URL, _accept = "text/html,application/xhtml+xml"): Promise<string> {
  return "";
}

export async function fetchMediaJson(_url: URL): Promise<unknown> {
  return null;
}
