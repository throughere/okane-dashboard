import { decrypt, encrypt } from "./aead";
import { b64u, fromB64u, utf8, wipe, type Bytes } from "./encoding";
import { hkdfAes } from "./hkdf";

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const INFO = "okane/cli-login";
const aad = (code: string) => utf8(`${INFO}:${code}`);

export type HandoffKeys = { privateKey: CryptoKey; publicKey: string };

export async function handoffKeys(): Promise<HandoffKeys> {
  const pair = (await crypto.subtle.generateKey(CURVE, false, ["deriveBits"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: b64u(raw) };
}

async function shared(privateKey: CryptoKey, publicKey: string): Promise<CryptoKey> {
  const peer = await crypto.subtle.importKey("raw", fromB64u(publicKey), CURVE, false, []);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, privateKey, 256));
  try {
    return await hkdfAes(bits, INFO);
  } finally {
    wipe(bits);
  }
}

export async function sealHandoff(publicKey: string, secret: Uint8Array, code: string): Promise<{ epk: string; sealed: string }> {
  const mine = await handoffKeys();
  const key = await shared(mine.privateKey, publicKey);
  return { epk: mine.publicKey, sealed: b64u(await encrypt(key, secret, aad(code))) };
}

export async function openHandoff(keys: HandoffKeys, epk: string, sealed: string, code: string): Promise<Bytes> {
  const key = await shared(keys.privateKey, epk);
  return decrypt(key, fromB64u(sealed), aad(code), "handoff");
}

export const validHandoffKey = (publicKey: unknown): publicKey is string => {
  if (typeof publicKey !== "string" || publicKey.length > 100) return false;
  try {
    const raw = fromB64u(publicKey);
    return raw.length === 65 && raw[0] === 4;
  } catch {
    return false;
  }
};
