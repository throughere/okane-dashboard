import { bytes, concat, random, type Bytes } from "./encoding";

export const VERSION = 0x01;
const NONCE = 12;
const TAG = 16;

export async function encrypt(
  key: CryptoKey,
  plain: Uint8Array,
  aad: Uint8Array,
): Promise<Bytes> {
  const iv = random(NONCE);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: bytes(aad), tagLength: TAG * 8 },
    key,
    bytes(plain),
  );
  return concat(Uint8Array.of(VERSION), iv, new Uint8Array(ct));
}

export async function decrypt(
  key: CryptoKey,
  sealed: Uint8Array,
  aad: Uint8Array,
  what: string,
): Promise<Bytes> {
  if (sealed.length < 1 + NONCE + TAG) throw new Error(`${what}: too short`);
  if (sealed[0] !== VERSION)
    throw new Error(`${what}: unknown version ${sealed[0]}`);
  try {
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: bytes(sealed.slice(1, 1 + NONCE)),
        additionalData: bytes(aad),
        tagLength: TAG * 8,
      },
      key,
      bytes(sealed.slice(1 + NONCE)),
    );
    return new Uint8Array(plain);
  } catch {
    throw new Error(
      `${what}: cannot decrypt (wrong key, wrong context or tampered)`,
    );
  }
}
