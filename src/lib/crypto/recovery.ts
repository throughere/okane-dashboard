import { b64u, fromB64u, hex, random, wipe, type Bytes } from "./encoding";
import { hkdfAes, hkdfBits } from "./hkdf";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ALIASES: Record<string, string> = { O: "0", I: "1", L: "1" };
const BYTES = 25;
const CHARS = 40;

export function formatRecoveryKey(key: Uint8Array): string {
  if (key.length !== BYTES) throw new Error("recovery: key must be 25 bytes");
  let out = "";
  let acc = 0;
  let bits = 0;
  for (const b of key) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  return out.match(/.{5}/g)!.join("-");
}

export function newRecoveryKey(): string {
  const key = random(BYTES);
  const text = formatRecoveryKey(key);
  wipe(key);
  return text;
}

export function parseRecoveryKey(text: string): Bytes {
  const clean = text.toUpperCase().replace(/[\s-]+/g, "");
  if (clean.length !== CHARS)
    throw new Error(
      `recovery: expected ${CHARS} characters, got ${clean.length}`,
    );
  const out = new Uint8Array(BYTES);
  let acc = 0;
  let bits = 0;
  let at = 0;
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ALIASES[ch] ?? ch);
    if (v < 0) throw new Error(`recovery: invalid character "${ch}"`);
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (acc >> bits) & 255;
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

export async function recoveryKeys(
  key: Uint8Array,
): Promise<{ recoveryKek: CryptoKey; recoveryProof: string }> {
  if (key.length !== BYTES) throw new Error("recovery: key must be 25 bytes");
  const proof = await hkdfBits(key, "okane/recovery-auth");
  const recoveryProof = b64u(proof);
  wipe(proof);
  return {
    recoveryKek: await hkdfAes(key, "okane/recovery-wrap"),
    recoveryProof,
  };
}

export async function proofHash(proof: string): Promise<string> {
  const raw = fromB64u(proof);
  if (raw.length !== 32) throw new Error("recovery: proof must be 32 bytes");
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)));
}
