import { argon2id } from "hash-wasm";
import { b64u, random, wipe, type Bytes } from "./encoding";
import { hkdfAes, hkdfBits } from "./hkdf";

export type KdfParams = { m: number; t: number; p: number };

export const KDF_DEFAULTS: KdfParams = Object.freeze({ m: 65536, t: 3, p: 1 });

export const KDF_MAX: KdfParams = Object.freeze({ m: 1048576, t: 10, p: 4 });

export function assertKdfFloor(params: KdfParams) {
  const { m, t, p } = params ?? {};
  const ok = (x: unknown, lo: number, hi: number) =>
    Number.isSafeInteger(x) && (x as number) >= lo && (x as number) <= hi;
  if (
    !ok(m, KDF_DEFAULTS.m, KDF_MAX.m) ||
    !ok(t, KDF_DEFAULTS.t, KDF_MAX.t) ||
    !ok(p, KDF_DEFAULTS.p, KDF_MAX.p)
  )
    throw new Error(`kdf: params out of range (m=${m}, t=${t}, p=${p})`);
}

export function randomSalt(): Bytes {
  return random(16);
}

export async function deriveMaster(
  password: string,
  salt: Uint8Array,
  params: KdfParams = KDF_DEFAULTS,
): Promise<Bytes> {
  const { m, t, p } = params;
  if (![m, t, p].every(Number.isInteger) || t < 1 || p < 1 || m < 8 * p)
    throw new Error("kdf: invalid params");
  if (salt.length < 16) throw new Error("kdf: salt too short");
  const out = await argon2id({
    password: password.normalize("NFC"),
    salt,
    memorySize: m,
    iterations: t,
    parallelism: p,
    hashLength: 32,
    outputType: "binary",
  });
  return new Uint8Array(out);
}

export async function deriveLogin(
  master: Uint8Array,
): Promise<{ authKey: string; passwordKek: CryptoKey }> {
  const auth = await hkdfBits(master, "okane/auth");
  const authKey = b64u(auth);
  wipe(auth);
  return { authKey, passwordKek: await hkdfAes(master, "okane/wrap") };
}
