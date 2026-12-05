type StreamTarget = { url: string; allowedHosts: string[]; expiresAt: number };

export function signStreamUrl(_target: string, _allowedHosts: string[]): string {
  return "/api/stream?u=placeholder";
}

export function verifyStreamUrl(_token: string): StreamTarget | null {
  return null;
}
