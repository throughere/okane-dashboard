import { bytes, utf8, type Bytes } from "./encoding";

const empty = new Uint8Array(0);

function base(ikm: Uint8Array) {
  return crypto.subtle.importKey("raw", bytes(ikm), "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
}

function params(info: string): HkdfParams {
  return { name: "HKDF", hash: "SHA-256", salt: empty, info: utf8(info) };
}

export async function hkdfBits(
  ikm: Uint8Array,
  info: string,
  length = 32,
): Promise<Bytes> {
  const bits = await crypto.subtle.deriveBits(
    params(info),
    await base(ikm),
    length * 8,
  );
  return new Uint8Array(bits);
}

export async function hkdfAes(
  ikm: Uint8Array,
  info: string,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    params(info),
    await base(ikm),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function hkdfHmac(
  ikm: Uint8Array,
  info: string,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    params(info),
    await base(ikm),
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
}
