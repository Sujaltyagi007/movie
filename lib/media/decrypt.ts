// Protection scheme: custom PRNG-XOR stream cipher.
// Format: "v1." + base64url(nonce[12] || ciphertext)
// Key derivation: 4× FNV-1a seeded with golden-ratio constant, mixed with
// static key then nonce. PRNG: 4-state generator producing 32-bit words;
// each plaintext byte XORed with the corresponding byte of the current word.
// Plaintext is UTF-8 JSON.
const SEAL_KEY = "vY7#qL2!mZ9@wK4$";

export function decryptSealedPayload(payload: string): unknown {
  let trimmed = payload.trim();
  if (!trimmed.startsWith("v1.")) {
    const m = trimmed.match(/v1\.[A-Za-z0-9_-]{20,}/);
    if (!m) return null;
    trimmed = m[0];
  }

  try {
    const b64 = trimmed.slice(3).replace(/-/g, "+").replace(/_/g, "/");
    const raw = Buffer.from(b64, "base64");
    if (raw.length <= 12) return null;

    const nonce = raw.subarray(0, 12);
    const body = Uint8Array.from(raw.subarray(12));

    const state: number[] = [];
    for (let n = 0; n < 4; n++) {
      let h = (0x811c9dc5 ^ Math.imul(0x9e3779b9, n)) >>> 0;
      for (let i = 0; i < SEAL_KEY.length; i++) { h = Math.imul(h ^ SEAL_KEY.charCodeAt(i), 0x1000193) >>> 0 }
      for (let i = 0; i < nonce.length; i++) { h = Math.imul(h ^ nonce[i], 0x1000193) >>> 0 }
      state.push(h);
    }

    let [s0, s1, s2, s3] = state;
    let word = 0;
    for (let i = 0; i < body.length; i++) {
      if ((i & 3) === 0) {
        let t = ((s0 >>> 0) + (s1 >>> 0)) | 0;
        s0 = s1 ^ (s1 >>> 9);
        s1 = ((s2 >>> 0) + (s2 << 3)) | 0;
        s3 = ((s3 >>> 0) + 1) | 0;
        t = (t + s3) | 0;
        s2 = (((s2 << 21) | (s2 >>> 11)) + t) | 0;
        word = t >>> 0;
      }
      body[i] ^= (word >>> ((i & 3) * 8)) & 255;
    }

    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    return null;
  }
}
