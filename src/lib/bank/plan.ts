import type { Bodies, Doc, Kind, Store } from "#lib/engine/model.ts";

export type Put<K extends Kind = Kind> = {
  id: string;
  kind: K;
  parentId: string | null;
  refId: string | null;
  ext: string | null;
  body: Bodies[K];
};

export type Plan = { puts: Put[]; deletes: string[] };

export type Commit = (plan: Plan) => Promise<unknown>;

export const emptyPlan = (p: Plan) => !p.puts.length && !p.deletes.length;

type Any = Doc<Bodies[Kind]>;

export type Fields<K extends Kind> = {
  id?: string;
  parentId: string | null;
  refId?: string | null;
  ext: string | null;
  body: Bodies[K];
};

export class Draft {
  readonly store: Store;
  #kinds = new Map<Kind, Map<string, Any>>();
  #kindOf = new Map<string, Kind>();
  #kids = new Map<string, Set<string>>();
  #puts = new Map<string, Put>();
  #deletes: string[] = [];
  #fresh = new Set<string>();

  constructor(store: Store) {
    this.store = store;
    for (const [kind, list] of Object.entries(store.docs) as [Kind, Any[] | undefined][]) {
      for (const doc of list ?? []) this.#index(kind, doc);
    }
  }

  #index(kind: Kind, doc: Any) {
    let byId = this.#kinds.get(kind);
    if (!byId) this.#kinds.set(kind, (byId = new Map()));
    byId.set(doc.id, doc);
    this.#kindOf.set(doc.id, kind);
    if (doc.parentId) {
      let kids = this.#kids.get(doc.parentId);
      if (!kids) this.#kids.set(doc.parentId, (kids = new Set()));
      kids.add(doc.id);
    }
  }

  #unindex(id: string) {
    const kind = this.#kindOf.get(id);
    if (!kind) return;
    const doc = this.#kinds.get(kind)!.get(id)!;
    this.#kinds.get(kind)!.delete(id);
    this.#kindOf.delete(id);
    if (doc.parentId) this.#kids.get(doc.parentId)?.delete(id);
  }

  get<K extends Kind>(kind: K, id: string): Doc<Bodies[K]> | undefined {
    return this.#kinds.get(kind)?.get(id) as Doc<Bodies[K]> | undefined;
  }

  list<K extends Kind>(kind: K): Doc<Bodies[K]>[] {
    return [...(this.#kinds.get(kind)?.values() ?? [])] as Doc<Bodies[K]>[];
  }

  children<K extends Kind>(kind: K, parentId: string): Doc<Bodies[K]>[] {
    const out: Doc<Bodies[K]>[] = [];
    for (const id of this.#kids.get(parentId) ?? []) {
      if (this.#kindOf.get(id) === kind) out.push(this.#kinds.get(kind)!.get(id) as Doc<Bodies[K]>);
    }
    return out;
  }

  put<K extends Kind>(kind: K, f: Fields<K>): string {
    const id = f.id ?? crypto.randomUUID();
    const old = this.get(kind, id);
    const now = new Date().toISOString();
    if (!old && !this.#kindOf.has(id)) this.#fresh.add(id);
    this.#unindex(id);
    const doc: Doc<Bodies[K]> = {
      id,
      parentId: f.parentId,
      refId: f.refId ?? null,
      ext: f.ext,
      v: old?.v ?? 1,
      body: f.body,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    };
    this.#index(kind, doc as Any);
    this.#puts.set(id, { id, kind, parentId: f.parentId, refId: f.refId ?? null, ext: f.ext, body: f.body } as Put);
    return id;
  }

  remove(id: string) {
    if (!this.#kindOf.has(id)) return;
    for (const kid of [...(this.#kids.get(id) ?? [])]) this.#drop(kid);
    this.#puts.delete(id);
    if (this.#fresh.has(id)) this.#fresh.delete(id);
    else this.#deletes.push(id);
    this.#unindex(id);
    this.#kids.delete(id);
  }

  #drop(id: string) {
    for (const kid of [...(this.#kids.get(id) ?? [])]) this.#drop(kid);
    this.#puts.delete(id);
    this.#fresh.delete(id);
    this.#unindex(id);
    this.#kids.delete(id);
  }

  get pending() {
    return this.#puts.size > 0 || this.#deletes.length > 0;
  }

  flush(): Plan {
    const plan = { puts: [...this.#puts.values()], deletes: this.#deletes };
    this.#puts = new Map();
    this.#deletes = [];
    this.#fresh = new Set();
    return plan;
  }
}

export const iso = (d: Date) => d.toISOString();

export const sameInstant = (a: string | null | undefined, b: string | null | undefined) =>
  a == null || b == null ? (a ?? null) === (b ?? null) : Date.parse(a) === Date.parse(b);
