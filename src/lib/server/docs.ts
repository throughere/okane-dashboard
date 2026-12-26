import { sql, type SQL } from "drizzle-orm";
import type { Conn, Db } from "#lib/database/db.ts";
import { DOC_KINDS, type DocKind } from "#lib/database/schema/index.ts";
import { isUuid } from "#lib/server/form.ts";
import { ApiError, bad, pgCode } from "#lib/server/api.ts";
import type { Mode } from "#lib/server/vault.ts";

export const MAX_PUTS = 2000;
export const MAX_JSON = 256 * 1024;
export const MAX_PHOTO = 4 * 1024 * 1024;
export const QUOTA = { docs: 250_000, bytes: 500 * 1024 * 1024 };
const OVERHEAD = 1 + 12 + 16;
const HEAVY: DocKind[] = ["raw", "photo"];
const PARENT: Partial<Record<DocKind, DocKind>> = {
  account: "connection",
  transaction: "account",
  raw: "transaction",
  placement: "dashboard",
  photo: "asset",
};
const REF: Partial<Record<DocKind, DocKind>> = { placement: "widget" };
const B64U = /^[A-Za-z0-9_-]*$/;

type Row = {
  id: string;
  kind: DocKind;
  parent_id: string | null;
  ref_id: string | null;
  ext: string | null;
  v: number;
  rev: number;
  data?: unknown;
  bin?: Buffer | null;
  sealed?: Buffer | null;
  is_sealed: boolean;
  created_at: Date;
  updated_at: Date;
};

export type WireDoc = {
  id: string;
  kind: DocKind;
  parentId: string | null;
  refId: string | null;
  ext: string | null;
  v: number;
  rev: number;
  body: "readable" | "sealed";
  data?: unknown;
  bin?: string;
  sealed?: string;
  createdAt: string;
  updatedAt: string;
};

export const uuids = (ids: string[]) => sql`${`{${ids.join(",")}}`}::uuid[]`;

function toWire(r: Row): WireDoc {
  const out: WireDoc = {
    id: r.id,
    kind: r.kind,
    parentId: r.parent_id,
    refId: r.ref_id,
    ext: r.ext,
    v: r.v,
    rev: r.rev,
    body: r.is_sealed ? "sealed" : "readable",
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
  if (r.data != null) out.data = r.data;
  if (r.bin) out.bin = Buffer.from(r.bin).toString("base64url");
  if (r.sealed) out.sealed = Buffer.from(r.sealed).toString("base64url");
  return out;
}

export async function modeOf(conn: Conn, userId: string, lock = false): Promise<Mode> {
  const r = await conn.execute(
    sql`select mode from vault where user_id = ${userId} ${lock ? sql`for share` : sql``}`,
  );
  return ((r.rows[0] as { mode?: Mode } | undefined)?.mode ?? "standard") as Mode;
}

const META = sql`id, kind, parent_id, ref_id, ext, v, rev, sealed is not null as is_sealed, created_at, updated_at`;

export async function listDocs(db: Db, userId: string): Promise<WireDoc[]> {
  const heavy = sql.raw(`array['${HEAVY.join("','")}']`);
  const r = await db.execute(sql`
    select ${META},
      case when kind = any(${heavy}) then null else data end as data,
      case when kind = any(${heavy}) then null else sealed end as sealed
    from doc where user_id = ${userId}`);
  return (r.rows as Row[]).map(toWire);
}

export type PageQuery = {
  kind?: DocKind;
  state?: "readable" | "sealed";
  ids?: string[];
  after?: string;
  limit: number;
};

export function pageQuery(params: URLSearchParams): PageQuery | null {
  const keys = ["kind", "state", "ids", "after", "limit"];
  if (!keys.some((k) => params.has(k))) return null;
  const q: PageQuery = { limit: 500 };
  const kind = params.get("kind");
  if (kind != null) {
    if (!DOC_KINDS.includes(kind as DocKind)) throw bad("Unknown kind");
    q.kind = kind as DocKind;
  }
  const state = params.get("state");
  if (state != null) {
    if (state !== "readable" && state !== "sealed") throw bad("Unknown state");
    q.state = state;
  }
  const ids = params.get("ids");
  if (ids != null) {
    q.ids = ids.split(",").filter(Boolean);
    if (q.ids.length > 500 || !q.ids.every(isUuid)) throw bad("Invalid ids");
  }
  const after = params.get("after");
  if (after != null) {
    if (!isUuid(after)) throw bad("Invalid cursor");
    q.after = after;
  }
  const limit = params.get("limit");
  if (limit != null) {
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > 500) throw bad("Invalid limit");
    q.limit = n;
  }
  if (q.kind === "photo") q.limit = Math.min(q.limit, 10);
  return q;
}

export async function pageDocs(db: Db, userId: string, q: PageQuery) {
  const where: SQL[] = [sql`user_id = ${userId}`];
  if (q.kind) where.push(sql`kind = ${q.kind}`);
  if (q.state === "readable") where.push(sql`sealed is null`);
  if (q.state === "sealed") where.push(sql`sealed is not null`);
  if (q.ids) where.push(sql`id = any(${uuids(q.ids.length ? q.ids : ["00000000-0000-0000-0000-000000000000"])})`);
  if (q.after) where.push(sql`id > ${q.after}::uuid`);
  const r = await db.execute(sql`
    select ${META}, data, bin, sealed from doc
    where ${sql.join(where, sql` and `)}
    order by id limit ${q.limit}`);
  const docs = (r.rows as Row[]).map(toWire);
  return { docs, next: docs.length === q.limit ? docs[docs.length - 1].id : null };
}

export async function getDoc(db: Db, userId: string, id: string, withBin = false) {
  const r = await db.execute(sql`
    select ${META}, data, sealed, ${withBin ? sql`bin` : sql`null::bytea as bin`}
    from doc where user_id = ${userId} and id = ${id}`);
  const row = r.rows[0] as Row | undefined;
  return row ?? null;
}

export function oneDoc(row: Row): WireDoc {
  if (row.kind === "photo") return toWire({ ...row, data: null, bin: null, sealed: null });
  return toWire(row);
}

type Put = {
  id: string;
  kind: DocKind;
  parentId: string | null;
  refId: string | null;
  ext: string | null;
  v: number;
  rev: number | null;
  data?: unknown;
  bin?: Buffer;
  sealed?: Buffer;
};

function nullableUuid(v: unknown, label: string): string | null {
  if (v == null) return null;
  if (!isUuid(v)) throw bad(`Invalid ${label}`);
  return v.toLowerCase();
}

function bytes(v: unknown, label: string): Buffer {
  if (typeof v !== "string" || !B64U.test(v) || v.length % 4 === 1) throw bad(`Invalid ${label}`);
  return Buffer.from(v, "base64url");
}

function parsePut(x: unknown): Put {
  if (!x || typeof x !== "object") throw bad("Invalid put");
  const o = x as Record<string, unknown>;
  if (!isUuid(o.id)) throw bad("Invalid id");
  const id = o.id.toLowerCase();
  if (!DOC_KINDS.includes(o.kind as DocKind)) throw bad(`Unknown kind for ${id}`);
  const kind = o.kind as DocKind;
  if (!Number.isInteger(o.v) || (o.v as number) < 1 || (o.v as number) > 1000) throw bad(`Invalid v for ${id}`);
  if (o.rev != null && (!Number.isInteger(o.rev) || (o.rev as number) < 1)) throw bad(`Invalid rev for ${id}`);
  if (o.ext != null && (typeof o.ext !== "string" || !o.ext || o.ext.length > 256)) throw bad(`Invalid ext for ${id}`);
  const put: Put = {
    id,
    kind,
    parentId: nullableUuid(o.parentId, "parentId"),
    refId: nullableUuid(o.refId, "refId"),
    ext: (o.ext as string | null | undefined) ?? null,
    v: o.v as number,
    rev: (o.rev as number | null | undefined) ?? null,
  };
  if (put.parentId && !PARENT[kind]) throw bad(`A ${kind} has no parent`);
  if (put.refId && !REF[kind]) throw bad(`A ${kind} has no ref`);
  const given = ["data", "bin", "sealed"].filter((k) => o[k] != null);
  if (given.length !== 1) throw bad(`Exactly one body is required for ${id}`);
  if (o.sealed != null) {
    const s = bytes(o.sealed, "sealed");
    const block = kind === "photo" ? 4096 : 64;
    const max = kind === "photo" ? MAX_PHOTO + 4096 : MAX_JSON;
    const plain = s.length - OVERHEAD;
    if (s[0] !== 1 || plain < block || plain % block !== 0 || plain > max) throw bad(`Invalid sealed body for ${id}`);
    put.sealed = s;
  } else if (kind === "photo") {
    if (o.bin == null) throw bad(`A photo needs bin or sealed`);
    const b = bytes(o.bin, "bin");
    if (b.length > MAX_PHOTO) throw new ApiError(413, { error: "Photo is too large" });
    put.bin = b;
  } else {
    if (o.data == null || typeof o.data !== "object") throw bad(`Invalid data for ${id}`);
    if (Buffer.byteLength(JSON.stringify(o.data)) > MAX_JSON) throw new ApiError(413, { error: `Body of ${id} is too large` });
    put.data = o.data;
  }
  return put;
}

export function parseBatch(body: Record<string, unknown>) {
  const rawPuts = body.puts ?? [];
  const rawDeletes = body.deletes ?? [];
  if (!Array.isArray(rawPuts) || !Array.isArray(rawDeletes)) throw bad("puts and deletes must be arrays");
  if (rawPuts.length > MAX_PUTS || rawDeletes.length > MAX_PUTS) throw new ApiError(413, { error: "Batch is too large" });
  const puts = rawPuts.map(parsePut);
  const deletes = rawDeletes.map((d) => {
    const o = (d ?? {}) as Record<string, unknown>;
    if (!isUuid(o.id) || !Number.isInteger(o.rev) || (o.rev as number) < 1) throw bad("Invalid delete");
    return { id: o.id.toLowerCase(), rev: o.rev as number };
  });
  const seen = new Set<string>();
  for (const id of [...puts.map((p) => p.id), ...deletes.map((d) => d.id)]) {
    if (seen.has(id)) throw bad(`Document ${id} appears twice`);
    seen.add(id);
  }
  return { puts, deletes };
}

const RECORD = sql.raw(
  "x(id uuid, kind text, parent_id uuid, ref_id uuid, ext text, v int, data jsonb, bin text, sealed text)",
);

function recordset(puts: Put[]) {
  return JSON.stringify(
    puts.map((p) => ({
      id: p.id,
      kind: p.kind,
      parent_id: p.parentId ?? undefined,
      ref_id: p.refId ?? undefined,
      ext: p.ext ?? undefined,
      v: p.v,
      data: p.data,
      bin: p.bin?.toString("hex"),
      sealed: p.sealed?.toString("hex"),
    })),
  );
}

export type Usage = { docs: number; bytes: number };

export async function usage(conn: Conn, userId: string): Promise<Usage> {
  const r = await conn.execute(sql`select docs::float8 as docs, bytes::float8 as bytes from doc_usage where user_id = ${userId}`);
  const row = r.rows[0] as Usage | undefined;
  return { docs: row?.docs ?? 0, bytes: row?.bytes ?? 0 };
}

export function overQuota(before: Usage, after: Usage, quota: Usage = QUOTA): string | null {
  if (after.docs > quota.docs && after.docs > before.docs)
    return `Storage is full: the limit is ${quota.docs.toLocaleString("en")} documents. Delete some to add more.`;
  if (after.bytes > quota.bytes && after.bytes > before.bytes)
    return `Storage is full: the limit is ${Math.round(quota.bytes / 1024 / 1024)} MB. Delete photos or old data to add more.`;
  return null;
}

const conflict = (ids: Iterable<string>) => new ApiError(409, { conflicts: [...new Set(ids)] });

export async function writeDocs(db: Db, userId: string, batch: ReturnType<typeof parseBatch>) {
  const { puts, deletes } = batch;
  try {
    return await db.transaction(async (tx) => {
      const mode = await modeOf(tx, userId, true);
      const before = puts.length ? await usage(tx, userId) : null;
      for (const p of puts) {
        if (p.sealed && mode === "standard") throw bad("Encryption is off: send readable bodies");
        if (!p.sealed && mode === "encrypted") throw bad("Encryption is on: send sealed bodies");
      }

      if (puts.length) {
        const kinds = [...new Set(puts.map((p) => p.kind))];
        const tops = await tx.execute(sql`
          select kind, max(v)::int as v from doc
          where user_id = ${userId} and kind = any(${`{${kinds.join(",")}}`}::text[]) group by kind`);
        const top = new Map((tops.rows as { kind: string; v: number }[]).map((r) => [r.kind, r.v]));
        if (puts.some((p) => p.v < (top.get(p.kind) ?? 0)))
          throw new ApiError(409, { error: "Okane was updated. Reload the page.", reload: true, conflicts: [] });
      }

      const ids = [...puts.map((p) => p.id), ...deletes.map((d) => d.id)];
      const found = ids.length
        ? ((
            await tx.execute(sql`
              select id, user_id, kind, rev from doc where id = any(${uuids(ids)}) order by id for update`)
          ).rows as { id: string; user_id: string; kind: DocKind; rev: number }[])
        : [];
      const existing = new Map(found.map((r) => [r.id, r]));
      const conflicts: string[] = [];
      for (const p of puts) {
        const e = existing.get(p.id);
        if (p.rev == null ? e : !e || e.user_id !== userId || e.rev !== p.rev) conflicts.push(p.id);
        else if (e && e.kind !== p.kind) throw bad(`The kind of ${p.id} cannot change`);
      }
      for (const d of deletes) {
        const e = existing.get(d.id);
        if (!e || e.user_id !== userId || e.rev !== d.rev) conflicts.push(d.id);
      }

      const putKinds = new Map(puts.map((p) => [p.id, p.kind]));
      const deleted = new Set(deletes.map((d) => d.id));
      const links = [...new Set(puts.flatMap((p) => [p.parentId, p.refId]).filter((l): l is string => !!l && !putKinds.has(l)))];
      const linked = links.length
        ? ((
            await tx.execute(sql`
              select id, user_id, kind from doc where id = any(${uuids(links)}) for share`)
          ).rows as { id: string; user_id: string; kind: DocKind }[])
        : [];
      const linkKinds = new Map(linked.filter((l) => l.user_id === userId).map((l) => [l.id, l.kind]));
      for (const p of puts) {
        for (const [link, want] of [
          [p.parentId, PARENT[p.kind]],
          [p.refId, REF[p.kind]],
        ] as const) {
          if (!link) continue;
          const kind = putKinds.get(link) ?? linkKinds.get(link);
          if (!kind || deleted.has(link)) conflicts.push(p.id);
          else if (kind !== want) throw bad(`A ${p.kind} cannot link to a ${kind}`);
        }
      }

      const extKeys = new Map<string, string>();
      for (const p of puts) {
        if (!p.ext) continue;
        const key = `${p.kind}\u0000${p.parentId ?? ""}\u0000${p.ext}`;
        const other = extKeys.get(key);
        if (other) conflicts.push(other, p.id);
        else extKeys.set(key, p.id);
      }
      const withExt = puts.filter((p) => p.ext);
      if (withExt.length) {
        const taken = await tx.execute(sql`
          select x.id::text as id from jsonb_to_recordset(${recordset(withExt.map((p) => ({ ...p, data: undefined, bin: undefined, sealed: undefined })))}::jsonb) as ${RECORD}
          join doc d on d.user_id = ${userId} and d.kind = x.kind and d.ext = x.ext
            and coalesce(d.parent_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(x.parent_id, '00000000-0000-0000-0000-000000000000'::uuid)
          where d.id <> x.id and d.id <> all(${uuids(ids)})`);
        for (const r of taken.rows as { id: string }[]) conflicts.push(r.id);
      }
      if (conflicts.length) throw conflict(conflicts);

      if (deletes.length) {
        await tx.execute(sql`delete from doc where user_id = ${userId} and id = any(${uuids(deletes.map((d) => d.id))})`);
      }
      const revs: Record<string, number> = {};
      const fresh = puts.filter((p) => p.rev == null);
      const changed = puts.filter((p) => p.rev != null);
      for (const part of chunks(fresh)) {
        await tx.execute(sql`
          insert into doc (id, user_id, kind, parent_id, ref_id, ext, v, rev, data, bin, sealed)
          select x.id, ${userId}, x.kind, x.parent_id, x.ref_id, x.ext, x.v, 1, x.data, decode(x.bin, 'hex'), decode(x.sealed, 'hex')
          from jsonb_to_recordset(${recordset(part)}::jsonb) as ${RECORD}`);
        for (const p of part) revs[p.id] = 1;
      }
      for (const part of chunks(changed)) {
        const r = await tx.execute(sql`
          update doc set parent_id = x.parent_id, ref_id = x.ref_id, ext = x.ext, v = x.v,
            data = x.data, bin = decode(x.bin, 'hex'), sealed = decode(x.sealed, 'hex'),
            rev = doc.rev + 1, updated_at = now()
          from jsonb_to_recordset(${recordset(part)}::jsonb) as ${RECORD}
          where doc.id = x.id and doc.user_id = ${userId}
          returning doc.id::text as id, doc.rev`);
        for (const row of r.rows as { id: string; rev: number }[]) revs[row.id] = row.rev;
      }
      if (before) {
        const full = overQuota(before, await usage(tx, userId));
        if (full) throw new ApiError(413, { error: full });
      }
      return { revs };
    });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const { code } = pgCode(e);
    if (code === "23505") throw conflict(puts.filter((p) => p.ext || p.rev == null).map((p) => p.id));
    if (code === "23503" || code === "40P01" || code === "40001") throw conflict(puts.map((p) => p.id));
    if (code === "22P05" || code === "22P02" || code === "23514") throw bad("Invalid document body");
    throw e;
  }
}

function* chunks(items: Put[]) {
  let start = 0;
  let size = 0;
  for (let i = 0; i < items.length; i++) {
    const p = items[i];
    size += ((p.bin?.length ?? 0) + (p.sealed?.length ?? 0)) * 2 + (p.data ? JSON.stringify(p.data).length : 0) + 200;
    if (size > 32 * 1024 * 1024 || i + 1 - start >= 1000) {
      yield items.slice(start, i + 1);
      start = i + 1;
      size = 0;
    }
  }
  if (start < items.length) yield items.slice(start);
}
