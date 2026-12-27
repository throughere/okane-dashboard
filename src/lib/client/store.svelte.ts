import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import type { Docs, Kind, Rate, Store } from "#lib/engine/model.ts";
import { api as defaultApi, Conflict, NotFound, ReloadRequired, type Api, type Mode, type State, type WireDoc, type WirePut } from "./api.ts";
import { decode, encode, HEAVY, metaOf, openBody, writeState, type Put } from "./codec.ts";
import { keys as defaultKeys, type Keys } from "./keys.svelte.ts";
import type { Change } from "./commands/util.ts";
import { useNumberFormat } from "#lib/numbers.ts";
import { localDay } from "#lib/time.ts";

export const ORDER: Kind[] = [
  "connection", "account", "transaction", "raw", "group", "category",
  "rule", "dashboard", "widget", "placement", "asset", "regular", "settings", "photo",
];

export const CHUNK = 500;
export const CHUNK_BYTES = 4 * 1024 * 1024;
const BATCH = 250;
const IDS = 100;

export type Status = "idle" | "loading" | "locked" | "ready" | "error";

export class Stale extends Error {
  constructor(public ids: string[], public repeated = false, gone = false) {
    super(gone ? "This was deleted on another device." : "This was changed on another device. Try again.");
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function pack<T>(list: T[], size: (x: T) => number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let bytes = 0;
  for (const x of list) {
    const n = size(x);
    if (cur.length && (cur.length >= CHUNK || bytes + n > CHUNK_BYTES)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(x);
    bytes += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

export class DataStore {
  status = $state<Status>("idle");
  error = $state.raw<unknown>(null);
  progress = $state({ done: 0, total: 0 });
  broken = $state.raw<string[]>([]);
  docs = $state.raw<Docs>({});
  rates = $state.raw<Rate[]>([]);
  version = $state(0);
  saving = $state(0);

  store: Store = $derived({ docs: this.docs, rates: this.rates });
  #built: Ledger | null = null;
  ledger: Ledger = $derived.by(() => (this.#built = buildLedger(this.store, { before: this.#built })));
  dateFormat = $derived(this.ledger.dateFormat);
  numberFormat = $derived(this.ledger.numberFormat);
  weekStart = $derived(this.ledger.weekStart);

  #api: Api;
  #keys: Keys;
  #docs = new Map<string, Put>();
  #revs = new Map<string, number>();
  #states = new Map<string, State>();
  #loading: Promise<boolean> | null = null;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(opts: { api?: Api; keys?: Keys } = {}) {
    this.#api = opts.api ?? defaultApi;
    this.#keys = opts.keys ?? defaultKeys;
  }

  get keys() {
    return this.#keys;
  }

  get api() {
    return this.#api;
  }

  get(id: string): Put | null {
    return this.#docs.get(id) ?? null;
  }

  rev(id: string): number | null {
    return this.#revs.get(id) ?? null;
  }

  state(id: string): State | null {
    return this.#states.get(id) ?? null;
  }

  count(state?: State) {
    if (!state) return this.#docs.size;
    let n = 0;
    for (const s of this.#states.values()) if (s === state) n++;
    return n;
  }

  ids(state: State): string[] {
    return [...this.#states].filter(([, s]) => s === state).map(([id]) => id);
  }

  load(): Promise<boolean> {
    return (this.#loading ??= this.#load().finally(() => (this.#loading = null)));
  }

  refresh() {
    return this.load();
  }

  freshen(): Promise<void> {
    return this.#enqueue(async () => {
      if (this.status !== "ready") return;
      if (localDay(new Date()) !== this.ledger.today) this.#publish();
      const list = await this.#api.docs.list();
      if (list.docs.length === this.#revs.size && list.docs.every((d) => this.#revs.get(d.id) === d.rev)) return;
      if (!(await this.#take(list))) this.status = "locked";
    });
  }

  async #load(): Promise<boolean> {
    this.status = "loading";
    this.error = null;
    try {
      const [list, rates] = await Promise.all([this.#api.docs.list(), this.#api.rates.list()]);
      if (!(await this.#take(list))) {
        this.status = "locked";
        return false;
      }
      this.rates = rates.rates;
      this.status = "ready";
      return true;
    } catch (e) {
      this.status = "error";
      this.error = e;
      throw e;
    }
  }

  async #take(list: { mode: Mode; docs: WireDoc[] }): Promise<boolean> {
    this.#keys.observe(list.mode);
    if (list.docs.some((d) => d.body === "sealed") && !this.#keys.vault) return false;
    const ctx = this.#keys.ctx();
    const docs = new Map<string, Put>();
    const revs = new Map<string, number>();
    const states = new Map<string, State>();
    const broken: string[] = [];
    const total = list.docs.length;
    this.progress = { done: 0, total };
    let rested = performance.now();
    for (let i = 0; i < total; i += BATCH) {
      const part = list.docs.slice(i, i + BATCH);
      const out = await Promise.allSettled(part.map((w) => decode(w, ctx)));
      out.forEach((r, j) => {
        const w = part[j];
        if (r.status === "fulfilled") {
          docs.set(w.id, r.value);
          revs.set(w.id, w.rev);
          states.set(w.id, w.body);
        } else if (r.reason instanceof ReloadRequired) throw r.reason;
        else broken.push(w.id);
      });
      if (performance.now() - rested > 30) {
        this.progress = { done: i + part.length, total };
        await tick();
        rested = performance.now();
      }
    }
    this.#docs = docs;
    this.#revs = revs;
    this.#states = states;
    this.broken = broken;
    this.#publish();
    return true;
  }

  #publish() {
    const docs: Docs = {};
    for (const d of this.#docs.values()) ((docs[d.kind] ??= []) as Put[]).push(d);
    for (const kind of Object.keys(docs) as Kind[]) {
      const old = this.docs[kind], now = docs[kind]!;
      if (old?.length === now.length && now.every((d, i) => d === old[i])) docs[kind] = old as never;
    }
    this.docs = docs;
    this.version++;
  }

  #enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(fn, fn);
    this.#queue = next.catch(() => undefined);
    return next;
  }

  commit(c: Change | (() => Change), opts: { as?: State } = {}): Promise<Record<string, number>> {
    return this.#enqueue(() => this.#commit(typeof c === "function" ? c() : c, opts));
  }

  run(fn: (l: Ledger) => Change | Promise<Change>, opts: { as?: State } = {}): Promise<Change> {
    const once = async () => {
      const c = await fn(this.ledger);
      if (c.puts.length || c.deletes.length) await this.#commit(c, opts);
      return c;
    };
    return this.#enqueue(() =>
      once().catch((e) => {
        if (e instanceof Stale && e.repeated) return once();
        throw e;
      }),
    );
  }

  async #commit(c: Change, opts: { as?: State }): Promise<Record<string, number>> {
    const puts = [...c.puts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    const putIds = new Set(puts.map((p) => p.id));
    const deletes = [...new Set(c.deletes)].filter((id) => this.#revs.has(id) && !putIds.has(id));
    if (!puts.length && !deletes.length) return {};
    const ctx = this.#keys.ctx();
    const state = opts.as ?? writeState(ctx);
    const wire = await Promise.all(puts.map((p) => encode(p, ctx, { rev: this.#revs.get(p.id) ?? null, as: state })));
    const groups = pack(puts.map((p, i) => [p, wire[i]] as const), ([, w]) => (w.sealed?.length ?? 0) + (w.bin?.length ?? 0) + (w.data ? JSON.stringify(w.data).length : 0) + 300);
    const dels = chunk(deletes, CHUNK);
    this.saving++;
    try {
      return await this.#send(groups, dels, state);
    } finally {
      this.#publish();
      this.saving--;
    }
  }

  async #send(groups: (readonly [Put, WirePut])[][], dels: string[][], state: State): Promise<Record<string, number>> {
    const batches = groups.map((g) => ({ puts: g, deletes: [] as string[] }));
    if (!batches.length) batches.push({ puts: [], deletes: dels.shift() ?? [] });
    else batches[batches.length - 1].deletes = dels.shift() ?? [];
    for (const d of dels) batches.push({ puts: [], deletes: d });
    const all: Record<string, number> = {};
    for (const b of batches) {
      try {
        const { revs } = await this.#api.docs.write({
          puts: b.puts.map(([, w]) => w),
          deletes: b.deletes.map((id) => ({ id, rev: this.#revs.get(id)! })),
        });
        this.#apply(b.puts.map(([p]) => p), b.deletes, revs, state);
        Object.assign(all, revs);
      } catch (e) {
        if (e instanceof Conflict) {
          const ids = e.ids.length ? e.ids : [...b.puts.map(([p]) => p.id), ...b.deletes];
          const added = b.puts.some(([p]) => !this.#revs.has(p.id) && ids.includes(p.id));
          if (added) await this.#take(await this.#api.docs.list());
          else await this.#reload(ids);
          const gone = !added && !!b.puts.length && b.puts.every(([p]) => !this.#revs.has(p.id));
          throw new Stale(ids, added || b.deletes.some((id) => !this.#revs.has(id)), gone);
        }
        throw e;
      }
    }
    return all;
  }

  #apply(puts: Put[], deletes: string[], revs: Record<string, number>, state: State) {
    const at = new Date().toISOString();
    for (const p of puts) {
      const prev = this.#docs.get(p.id);
      this.#docs.set(p.id, {
        ...p,
        body: (HEAVY.includes(p.kind) ? null : p.body) as never,
        createdAt: prev?.createdAt ?? p.createdAt,
        updatedAt: at,
      });
      if (revs[p.id] != null) this.#revs.set(p.id, revs[p.id]);
      this.#states.set(p.id, state);
    }
    this.#drop(deletes);
  }

  #drop(ids: string[]) {
    if (!ids.length) return;
    const kids = new Map<string, string[]>();
    for (const d of this.#docs.values()) {
      for (const link of [d.parentId, d.refId]) {
        if (!link) continue;
        const list = kids.get(link);
        if (list) list.push(d.id);
        else kids.set(link, [d.id]);
      }
    }
    const stack = [...ids];
    while (stack.length) {
      const id = stack.pop()!;
      if (!this.#docs.delete(id) && !this.#revs.has(id)) continue;
      this.#revs.delete(id);
      this.#states.delete(id);
      stack.push(...(kids.get(id) ?? []));
    }
  }

  reload(ids: string[]): Promise<void> {
    return this.#enqueue(() => this.#reload(ids));
  }

  async #reload(ids: string[]) {
    const ctx = this.#keys.ctx();
    const found = new Map<string, WireDoc>();
    let mode: Mode | null = null;
    for (const part of chunk([...new Set(ids)], IDS)) {
      const r = await this.#api.docs.page({ ids: part, limit: IDS });
      mode = r.mode;
      for (const w of r.docs) found.set(w.id, w);
    }
    if (mode) this.#keys.observe(mode);
    const gone: string[] = [];
    for (const id of ids) {
      const w = found.get(id);
      if (!w) {
        gone.push(id);
        continue;
      }
      const d = await decode(w, ctx);
      if (HEAVY.includes(d.kind)) d.body = null as never;
      this.#docs.set(id, d);
      this.#revs.set(id, w.rev);
      this.#states.set(id, w.body);
    }
    this.#drop(gone);
    this.#publish();
  }

  async fetchBody(id: string): Promise<unknown> {
    const d = this.#docs.get(id);
    if (!d) throw new NotFound(404, { error: "Not found" });
    if (!HEAVY.includes(d.kind)) return d.body;
    const ctx = this.#keys.ctx();
    if (d.kind === "photo") {
      let r = await this.#api.docs.bin(id);
      let doc = d;
      if (r.rev !== this.#revs.get(id)) {
        await this.reload([id]);
        const fresh = this.#docs.get(id);
        if (!fresh) throw new NotFound(404, { error: "Not found" });
        doc = fresh;
        r = await this.#api.docs.bin(id);
      }
      const state = ctx.pinned && !ctx.decrypting ? (this.#states.get(id) ?? "sealed") : r.body;
      return openBody("photo", state, r.bytes, metaOf(ctx.userId, doc), ctx);
    }
    const w = await this.#api.docs.get(id);
    const full = await decode(w, ctx);
    if (w.rev !== this.#revs.get(id)) {
      this.#docs.set(id, { ...full, body: null as never });
      this.#revs.set(id, w.rev);
      this.#states.set(id, w.body);
      this.#publish();
    }
    return full.body;
  }
}

export const data = new DataStore();

useNumberFormat(() => data.numberFormat);
