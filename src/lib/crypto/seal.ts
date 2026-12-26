import { b64u, bytes, fromUtf8, utf8, wipe, type Bytes } from "./encoding";
import { decrypt, encrypt } from "./aead";

export type DocMeta = {
  userId: string;
  id: string;
  kind: string;
  v: number;
  parentId: string | null;
  refId: string | null;
};

const JSON_BLOCK = 64;
const BYTES_BLOCK = 4096;

function part(name: string, value: string) {
  if (
    typeof value !== "string" ||
    !value ||
    value === "-" ||
    value.includes("/")
  )
    throw new Error(`seal: invalid ${name}`);
  return value;
}

export function docAad(meta: DocMeta): string {
  const { userId, id, kind, v, parentId, refId } = meta;
  if (!Number.isInteger(v) || v < 0) throw new Error("seal: invalid v");
  const parent = parentId === null ? "-" : part("parentId", parentId);
  const ref = refId === null ? "-" : part("refId", refId);
  return `okane/doc/${part("userId", userId)}/${part("id", id)}/${part("kind", kind)}/${v}/${parent}/${ref}`;
}

function aad(meta: DocMeta): Bytes {
  return utf8(docAad(meta));
}

function padded(n: number, block: number) {
  return Math.max(block, Math.ceil(n / block) * block);
}

export async function sealJson(
  dataKey: CryptoKey,
  meta: DocMeta,
  value: unknown,
): Promise<Bytes> {
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error("seal: value is not JSON");
  const body = utf8(json);
  const plain = new Uint8Array(padded(body.length, JSON_BLOCK)).fill(0x20);
  plain.set(body);
  wipe(body);
  try {
    return await encrypt(dataKey, plain, aad(meta));
  } finally {
    wipe(plain);
  }
}

export async function openJson<T = unknown>(
  dataKey: CryptoKey,
  meta: DocMeta,
  sealed: Uint8Array,
): Promise<T> {
  const plain = await decrypt(dataKey, sealed, aad(meta), "seal");
  try {
    return JSON.parse(fromUtf8(plain)) as T;
  } finally {
    wipe(plain);
  }
}

export async function sealBytes(
  dataKey: CryptoKey,
  meta: DocMeta,
  data: Uint8Array,
): Promise<Bytes> {
  const plain = new Uint8Array(padded(4 + data.length, BYTES_BLOCK));
  new DataView(plain.buffer).setUint32(0, data.length);
  plain.set(data, 4);
  try {
    return await encrypt(dataKey, plain, aad(meta));
  } finally {
    wipe(plain);
  }
}

export async function openBytes(
  dataKey: CryptoKey,
  meta: DocMeta,
  sealed: Uint8Array,
): Promise<Bytes> {
  const plain = await decrypt(dataKey, sealed, aad(meta), "seal");
  const n = new DataView(plain.buffer).getUint32(0);
  if (n > plain.length - 4) throw new Error("seal: bad length prefix");
  const out = plain.slice(4, 4 + n);
  wipe(plain);
  return out;
}

export async function extId(
  extKey: CryptoKey,
  externalId: string,
): Promise<string> {
  return b64u(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", extKey, bytes(utf8(externalId))),
    ),
  );
}
