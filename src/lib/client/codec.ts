import { b64u, extId, fromB64u, openBytes, openJson, sealBytes, sealJson, type DocMeta, type Vault } from "#lib/crypto/index.ts";
import type { Bodies, Doc, Kind } from "#lib/engine/model.ts";
import { TooNew, upgrade, version } from "#lib/docs/upgrade.ts";
import { ReloadRequired, type Mode, type State, type WireDoc, type WirePut } from "./api.ts";

export type Put<K extends Kind = Kind> = Doc<Bodies[K]> & { kind: K };

export type Ctx = {
  userId: string;
  mode: Mode;
  vault: Vault | null;
  pinned?: boolean;
  decrypting?: boolean;
  full?: boolean;
};

export class Locked extends Error {
  constructor() {
    super("Okane is locked. Enter your password to continue.");
  }
}

export class Downgrade extends Error {
  constructor() {
    super("The server says encryption is off, but it was not turned off in this browser. Nothing was saved.");
  }
}

export class SealError extends Error {}

export class Unsealed extends Error {
  constructor() {
    super("The server sent readable data for an account that this browser knows is encrypted. It was not used.");
  }
}

export function readableOk(ctx: Ctx): boolean {
  if (ctx.mode === "encrypted") return false;
  if (ctx.vault && ctx.mode === "standard" && !ctx.decrypting) return false;
  if (ctx.pinned && !ctx.decrypting) return ctx.mode === "encrypting" && !ctx.full;
  return true;
}

export const HEAVY: Kind[] = ["raw", "photo"];

export function extOf(kind: Kind, body: unknown, refId: string | null): string | null {
  if (kind === "placement") return refId;
  if ((kind === "account" || kind === "transaction") && body && typeof body === "object") {
    const ext = (body as { externalId?: unknown }).externalId;
    return typeof ext === "string" && ext ? ext : null;
  }
  return null;
}

export function writeState(ctx: Ctx): State {
  if (ctx.mode === "standard") {
    if ((ctx.pinned || ctx.vault) && !ctx.decrypting) throw new Downgrade();
    return "readable";
  }
  return "sealed";
}

function allowed(ctx: Ctx, state: State) {
  if (state === "sealed") {
    if (ctx.mode === "standard") throw new SealError("Encryption is off: sealed bodies cannot be saved.");
    if (!ctx.vault) throw new Locked();
    return;
  }
  if (ctx.mode === "encrypted") throw new SealError("Encryption is on: readable bodies cannot be saved.");
  if (ctx.pinned && !ctx.decrypting) throw new Downgrade();
}

export const metaOf = (userId: string, d: { id: string; kind: Kind; v: number; parentId: string | null; refId: string | null }): DocMeta => ({
  userId,
  id: d.id,
  kind: d.kind,
  v: d.v,
  parentId: d.parentId,
  refId: d.refId,
});

function upgraded(kind: Kind, v: number, body: unknown) {
  try {
    return upgrade(kind, v, body);
  } catch (e) {
    if (e instanceof TooNew) throw new ReloadRequired({ error: "Okane was updated. Reload the page.", reload: true });
    throw e;
  }
}

export async function openBody(kind: Kind, state: State, raw: Uint8Array | unknown, meta: DocMeta, ctx: Ctx): Promise<unknown> {
  if (state === "readable") {
    if (!readableOk(ctx)) throw new Unsealed();
    return raw;
  }
  if (!ctx.vault) throw new Locked();
  return kind === "photo"
    ? openBytes(ctx.vault.dataKey, meta, raw as Uint8Array)
    : openJson(ctx.vault.dataKey, meta, raw as Uint8Array);
}

export async function decode(w: WireDoc, ctx: Ctx): Promise<Put> {
  const meta = metaOf(ctx.userId, w);
  let body: unknown = null;
  if (w.body !== "sealed" && !readableOk(ctx)) throw new Unsealed();
  if (w.body === "sealed") {
    if (!ctx.vault) throw new Locked();
    if (w.sealed != null) body = await openBody(w.kind, "sealed", fromB64u(w.sealed), meta, ctx);
  } else if (w.kind === "photo") {
    body = w.bin != null ? fromB64u(w.bin) : null;
  } else {
    body = w.data ?? null;
  }
  let v = w.v;
  if (body != null && w.kind !== "photo") {
    body = upgraded(w.kind, w.v, body);
    v = version(w.kind);
  } else if (w.v > version(w.kind)) upgraded(w.kind, w.v, null);
  return {
    id: w.id,
    kind: w.kind,
    parentId: w.parentId,
    refId: w.refId,
    ext: w.body === "sealed" ? extOf(w.kind, body, w.refId) : w.ext,
    v,
    body: body as never,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  };
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export async function encode(doc: Put, ctx: Ctx, opts: { rev?: number | null; as?: State } = {}): Promise<WirePut> {
  const state = opts.as ?? writeState(ctx);
  allowed(ctx, state);
  if (doc.body == null) throw new Error(`encode: ${doc.kind} ${doc.id} has no body`);
  const v = version(doc.kind);
  const put: WirePut = {
    id: doc.id,
    kind: doc.kind,
    parentId: doc.parentId,
    refId: doc.refId,
    ext: doc.ext,
    v,
    rev: opts.rev ?? null,
  };
  if (state === "readable") {
    if (doc.kind === "photo") put.bin = b64u(doc.body as Uint8Array);
    else put.data = doc.body;
    return put;
  }
  const { dataKey, extKey } = ctx.vault!;
  const meta = metaOf(ctx.userId, { ...doc, v });
  if (doc.kind === "photo") {
    const bytes = doc.body as Uint8Array;
    const sealed = await sealBytes(dataKey, meta, bytes);
    if (!same(await openBytes(dataKey, meta, sealed), bytes)) throw new SealError("Sealing check failed. Nothing was saved.");
    put.sealed = b64u(sealed);
  } else {
    const json = JSON.stringify(doc.body);
    const sealed = await sealJson(dataKey, meta, doc.body);
    if (JSON.stringify(await openJson(dataKey, meta, sealed)) !== json) throw new SealError("Sealing check failed. Nothing was saved.");
    put.sealed = b64u(sealed);
  }
  put.ext = doc.ext == null ? null : await extId(extKey, doc.ext);
  return put;
}
