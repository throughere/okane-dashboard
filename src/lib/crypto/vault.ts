import { b64u, fromB64u, hex, random, utf8, wipe, type Bytes } from "./encoding";
import { decrypt, encrypt } from "./aead";
import { hkdfAes, hkdfBits, hkdfHmac } from "./hkdf";

export type Vault = { dataKey: CryptoKey; extKey: CryptoKey };

const SECRET = 32;
const aad = utf8("okane/vault");

function check(secret: Uint8Array) {
  if (secret.length !== SECRET)
    throw new Error("vault: secret must be 32 bytes");
}

export function newVaultSecret(): Bytes {
  return random(SECRET);
}

export async function openVault(secret: Uint8Array): Promise<Vault> {
  check(secret);
  const [dataKey, extKey] = await Promise.all([
    hkdfAes(secret, "okane/data"),
    hkdfHmac(secret, "okane/ext"),
  ]);
  return { dataKey, extKey };
}

export async function wrapSecret(
  secret: Uint8Array,
  kek: CryptoKey,
): Promise<string> {
  check(secret);
  return b64u(await encrypt(kek, secret, aad));
}

export async function unwrapSecret(
  wrapped: string,
  kek: CryptoKey,
): Promise<Bytes> {
  const secret = await decrypt(kek, fromB64u(wrapped), aad, "vault");
  if (secret.length !== SECRET) {
    secret.fill(0);
    throw new Error("vault: unexpected secret length");
  }
  return secret;
}

export async function vaultProof(secret: Uint8Array): Promise<{ proof: string; hash: string }> {
  check(secret);
  const raw = await hkdfBits(secret, "okane/vault-proof");
  try {
    return { proof: b64u(raw), hash: hex(new Uint8Array(await crypto.subtle.digest("SHA-256", raw))) };
  } finally {
    wipe(raw);
  }
}
