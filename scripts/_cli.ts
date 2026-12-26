import { createInterface } from "node:readline";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse as devalue } from "devalue";
import { assertKdfFloor, deriveLogin, deriveMaster, fromB64u, openVault, unwrapSecret, wipe, type Vault } from "#lib/crypto/index.ts";
import {
  Conflict, createApi, ReloadRequired, Unauthorized, type Api, type Mode, type State, type VaultInfo, type WirePut,
} from "#lib/client/api.ts";
import { decode, encode, HEAVY, writeState, type Ctx, type Put } from "#lib/client/codec.ts";
import { planChange } from "#lib/client/commands/util.ts";
import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import type { Docs, Kind, Rate, Store } from "#lib/engine/model.ts";
import type { Commit, Plan } from "#lib/bank/plan.ts";

export class UsageError extends Error {}

export const ORDER: Kind[] = [
  "connection", "account", "transaction", "raw", "group", "category",
  "rule", "dashboard", "widget", "placement", "asset", "settings", "photo",
];

const CHUNK = 500;
const CHUNK_BYTES = 4 * 1024 * 1024;

export type Change = { puts: Put[]; deletes: string[] };

export function main(fn: () => Promise<unknown>) {
  fn().then(
    () => process.exit(0),
    (e) => {
      if (e instanceof DOMException && e.name === "AbortError") {
        console.error("Cancelled. What was saved so far stays.");
        process.exit(130);
      }
      const msg =
        e instanceof ReloadRequired ? "The server stores a newer document version than these scripts know. Update the scripts." :
        e instanceof Unauthorized ? "The session expired. Run the script again." :
        e instanceof Error ? e.message : String(e);
      console.error(msg);
      process.exit(e instanceof UsageError ? 2 : 1);
    },
  );
}

function hidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const input = process.stdin;
    process.stderr.write(question);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    let out = "";
    const done = (value: string) => {
      input.setRawMode(false);
      input.pause();
      input.off("data", onData);
      process.stderr.write("\n");
      resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") return done(out);
        if (ch === "\u0003") {
          input.setRawMode(false);
          process.stderr.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") out = out.slice(0, -1);
        else if (ch >= " ") out += ch;
      }
    };
    input.on("data", onData);
  });
}

function visible(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  process.stderr.write(question);
  return new Promise((resolve) => {
    let got = false;
    rl.once("line", (line) => {
      got = true;
      process.stderr.write("\n");
      rl.close();
      resolve(line);
    });
    rl.once("close", () => {
      if (!got) resolve("");
    });
  });
}

export async function askPassword(email: string): Promise<string> {
  const env = process.env.OKANE_PASSWORD;
  if (env) return env;
  const q = `Password for ${email}: `;
  const pw = process.stdin.isTTY ? await hidden(q) : await visible(q);
  if (!pw) throw new Error("No password given");
  return pw;
}

export const baseUrl = () => (process.env.OKANE_URL ?? "http://localhost:5174").replace(/\/+$/, "");

function jarFetch(base: string, jar: Map<string, string>): typeof fetch {
  const f = async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    headers.set("origin", base);
    const res = await fetch(input, { ...init, headers, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const at = pair.indexOf("=");
      if (at < 0) continue;
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      const gone = !value || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a) || /^\s*expires=thu, 01 jan 1970/i.test(a));
      if (gone) jar.delete(name);
      else jar.set(name, value);
    }
    return res;
  };
  return f as typeof fetch;
}

type Pin = { pinned: boolean; full: boolean };
type Pins = Record<string, Record<string, Pin>>;

const pinsFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "okane", "pins.json");

function readPins(): Pins {
  try {
    const p = JSON.parse(readFileSync(pinsFile(), "utf8"));
    return p && typeof p === "object" && !Array.isArray(p) ? (p as Pins) : {};
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Cannot read ${pinsFile()}: ${e instanceof Error ? e.message : e}. Fix or remove it.`);
  }
}

export function readPin(base: string, email: string): Pin {
  const p = readPins()[base]?.[email];
  return { pinned: p?.pinned === true, full: p?.full === true };
}

export function writePin(base: string, email: string, pin: Pin | null) {
  const all = readPins();
  const site = { ...(all[base] ?? {}) };
  if (pin && (pin.pinned || pin.full)) site[email] = pin;
  else delete site[email];
  all[base] = site;
  const file = pinsFile();
  mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

type ActionResult = { type: string; status?: number; data?: string };

async function loginForm(f: typeof fetch, base: string, email: string, authKey: string) {
  const body = new FormData();
  body.set("email", email);
  body.set("authKey", authKey);
  const res = await f(`${base}/login`, {
    method: "POST",
    body,
    headers: { "x-sveltekit-action": "true", accept: "application/json" },
  });
  const text = await res.text();
  let result: ActionResult;
  try {
    result = JSON.parse(text) as ActionResult;
  } catch {
    throw new Error(`Sign-in failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (result.data ? devalue(result.data) : {}) as { userId?: unknown; error?: unknown } | null;
  if (result.type === "success" && typeof data?.userId === "string") return { userId: data.userId };
  return {
    error: typeof data?.error === "string" ? data.error : `Could not sign in (${result.type} ${result.status ?? res.status}).`,
  };
}

export class Session {
  api: Api;
  base: string;
  email: string;
  userId: string;
  mode: Mode = "standard";
  vault: Vault | null = null;
  pin: Pin = { pinned: false, full: false };
  rates: Rate[] = [];
  broken: string[] = [];
  #docs = new Map<string, Put>();
  #revs = new Map<string, number>();
  #states = new Map<string, State>();
  #store: Store | null = null;
  #ledger: Ledger | null = null;

  constructor(o: { api: Api; base: string; email: string; userId: string }) {
    this.api = o.api;
    this.base = o.base;
    this.email = o.email;
    this.userId = o.userId;
  }

  ctx(): Ctx {
    return { userId: this.userId, mode: this.mode, vault: this.vault, pinned: this.pin.pinned, full: this.pin.full };
  }

  observe(mode: Mode) {
    this.mode = mode;
    if (mode === "encrypted" || mode === "encrypting") {
      const pin = { pinned: true, full: this.pin.full || mode === "encrypted" };
      if (pin.pinned !== this.pin.pinned || pin.full !== this.pin.full) writePin(this.base, this.email, pin);
      this.pin = pin;
    } else if (this.pin.pinned) {
      throw new Error(
        mode === "standard"
          ? `The server says encryption is off for ${this.email}, but it was on when this computer last saw it. Nothing was read or written. If you turned it off yourself, run once with OKANE_ACCEPT_STANDARD=1.`
          : `Encryption is being turned off for ${this.email}. Finish it in the browser first; nothing was read or written.`,
      );
    }
  }

  get(id: string): Put | null {
    return this.#docs.get(id) ?? null;
  }

  state(id: string): State | null {
    return this.#states.get(id) ?? null;
  }

  get store(): Store {
    if (!this.#store) {
      const docs: Docs = {};
      for (const d of this.#docs.values()) ((docs[d.kind] ??= []) as Put[]).push(d);
      this.#store = { docs, rates: this.rates };
    }
    return this.#store;
  }

  get ledger(): Ledger {
    return (this.#ledger ??= buildLedger(this.store));
  }

  #dirty() {
    this.#store = null;
    this.#ledger = null;
  }

  async load() {
    const [list, rates] = await Promise.all([this.api.docs.list(), this.api.rates.list()]);
    this.observe(list.mode);
    if (list.docs.some((d) => d.body === "sealed") && !this.vault) throw new Error("Documents are sealed but the vault is locked.");
    const ctx = this.ctx();
    this.#docs.clear();
    this.#revs.clear();
    this.#states.clear();
    this.broken = [];
    for (let i = 0; i < list.docs.length; i += 250) {
      const part = list.docs.slice(i, i + 250);
      const out = await Promise.allSettled(part.map((w) => decode(w, ctx)));
      out.forEach((r, j) => {
        const w = part[j];
        if (r.status === "fulfilled") {
          this.#docs.set(w.id, r.value);
          this.#revs.set(w.id, w.rev);
          this.#states.set(w.id, w.body);
        } else if (r.reason instanceof ReloadRequired) throw r.reason;
        else this.broken.push(w.id);
      });
    }
    if (this.broken.length) process.stderr.write(`warning: ${this.broken.length} document(s) could not be read and are left out\n`);
    this.rates = rates.rates;
    this.#dirty();
  }

  async reloadRates() {
    this.rates = (await this.api.rates.list()).rates;
    this.#dirty();
  }

  refreshRates = async () => {
    const r = await this.api.rates.refresh();
    await this.reloadRates();
    return r.added;
  };

  change(plan: Plan): Change {
    return planChange(plan, (id) => this.get(id)?.createdAt);
  }

  commitPlan: Commit = (plan) => this.commit(this.change(plan));

  summary(plan: Plan): string {
    const by = new Map<Kind, { created: number; changed: number }>();
    for (const p of plan.puts) {
      const s = by.get(p.kind) ?? { created: 0, changed: 0 };
      if (this.#docs.has(p.id)) s.changed++;
      else s.created++;
      by.set(p.kind, s);
    }
    const parts = ORDER.filter((k) => by.has(k)).map((k) => {
      const s = by.get(k)!;
      return `${k} ${[s.created ? `${s.created} new` : "", s.changed ? `${s.changed} changed` : ""].filter(Boolean).join(" + ")}`;
    });
    const dels = new Map<Kind, number>();
    for (const id of new Set(plan.deletes)) {
      const k = this.#docs.get(id)?.kind;
      if (k) dels.set(k, (dels.get(k) ?? 0) + 1);
    }
    for (const k of ORDER) if (dels.has(k)) parts.push(`${k} ${dels.get(k)} deleted`);
    return parts.length ? parts.join(", ") : "nothing to write";
  }

  async commit(c: Change): Promise<Record<string, number>> {
    const puts = [...c.puts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    const putIds = new Set(puts.map((p) => p.id));
    const deletes = [...new Set(c.deletes)].filter((id) => this.#revs.has(id) && !putIds.has(id));
    if (!puts.length && !deletes.length) return {};
    const ctx = this.ctx();
    const state = writeState(ctx);
    const wire = await Promise.all(puts.map((p) => encode(p, ctx, { rev: this.#revs.get(p.id) ?? null, as: state })));
    const size = (w: WirePut) => (w.sealed?.length ?? 0) + (w.bin?.length ?? 0) + (w.data ? JSON.stringify(w.data).length : 0) + 300;
    const batches: { puts: [Put, WirePut][]; deletes: string[] }[] = [];
    let cur: [Put, WirePut][] = [];
    let bytes = 0;
    puts.forEach((p, i) => {
      const n = size(wire[i]);
      if (cur.length && (cur.length >= CHUNK || bytes + n > CHUNK_BYTES)) {
        batches.push({ puts: cur, deletes: [] });
        cur = [];
        bytes = 0;
      }
      cur.push([p, wire[i]]);
      bytes += n;
    });
    if (cur.length) batches.push({ puts: cur, deletes: [] });
    const dels: string[][] = [];
    for (let i = 0; i < deletes.length; i += CHUNK) dels.push(deletes.slice(i, i + CHUNK));
    if (!batches.length) batches.push({ puts: [], deletes: dels.shift() ?? [] });
    else batches[batches.length - 1].deletes = dels.shift() ?? [];
    for (const d of dels) batches.push({ puts: [], deletes: d });
    const all: Record<string, number> = {};
    for (const b of batches) {
      let revs: Record<string, number>;
      try {
        ({ revs } = await this.api.docs.write({
          puts: b.puts.map(([, w]) => w),
          deletes: b.deletes.map((id) => ({ id, rev: this.#revs.get(id)! })),
        }));
      } catch (e) {
        if (e instanceof Conflict) throw new Error(`${e.ids.length || "Some"} document(s) changed somewhere else meanwhile. Nothing more was written; run the script again.`);
        throw e;
      }
      this.#apply(b.puts.map(([p]) => p), b.deletes, revs, state);
      Object.assign(all, revs);
    }
    return all;
  }

  #apply(puts: Put[], deletes: string[], revs: Record<string, number>, state: State) {
    const at = new Date().toISOString();
    for (const p of puts) {
      const prev = this.#docs.get(p.id);
      this.#docs.set(p.id, { ...p, body: (HEAVY.includes(p.kind) ? null : p.body) as never, createdAt: prev?.createdAt ?? p.createdAt, updatedAt: at });
      if (revs[p.id] != null) this.#revs.set(p.id, revs[p.id]);
      this.#states.set(p.id, state);
    }
    if (deletes.length) {
      const kids = new Map<string, string[]>();
      for (const d of this.#docs.values()) {
        for (const link of [d.parentId, d.refId]) if (link) kids.set(link, [...(kids.get(link) ?? []), d.id]);
      }
      const stack = [...deletes];
      while (stack.length) {
        const id = stack.pop()!;
        if (!this.#docs.delete(id) && !this.#revs.has(id)) continue;
        this.#revs.delete(id);
        this.#states.delete(id);
        stack.push(...(kids.get(id) ?? []));
      }
    }
    this.#dirty();
  }
}

export async function signIn(email: string, opts: { base?: string; password?: string; quiet?: boolean } = {}): Promise<Session> {
  const base = opts.base ?? baseUrl();
  const address = email.trim().toLowerCase();
  const jar = new Map<string, string>();
  const f = jarFetch(base, jar);
  const api = createApi({ base, fetch: f });
  const log = opts.quiet ? () => {} : (line: string) => process.stderr.write(`${line}\n`);

  const password = opts.password ?? (await askPassword(address));
  const pre = await api.vault.prelogin(address);
  assertKdfFloor(pre.kdf);
  log(`signing in to ${base} as ${address}…`);
  const master = await deriveMaster(password, fromB64u(pre.salt), pre.kdf);
  let login: Awaited<ReturnType<typeof deriveLogin>>;
  try {
    login = await deriveLogin(master);
  } finally {
    wipe(master);
  }

  const r = await loginForm(f, base, address, login.authKey);
  if ("error" in r) throw new Error(r.error);
  if (!jar.size) throw new Error("Signed in, but the server set no session cookie.");

  const s = new Session({ api, base, email: address, userId: r.userId });
  await unlock(s, log, async (info) => {
    if (!info.wrappedPassword) throw new Error(`Encryption is ${info.mode} but the server has no wrapped key.`);
    try {
      return await unwrapSecret(info.wrappedPassword, login.passwordKek);
    } catch {
      throw new Error("Password is incorrect.");
    }
  });
  return s;
}

export class SignedOut extends Error {}

function bearerFetch(base: string, token: string): typeof fetch {
  const f = async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    headers.set("origin", base);
    return fetch(input, { ...init, headers, redirect: "manual" });
  };
  return f as typeof fetch;
}

export async function tokenLogout(base: string, token: string) {
  const res = await bearerFetch(base, token)(`${base}/api/cli/logout`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: "{}",
  });
  return res.ok || res.status === 401;
}

export async function tokenSession(opts: { base: string; token: string; secret?: string | null; quiet?: boolean; again: string }): Promise<Session> {
  const { base, token } = opts;
  const log = opts.quiet ? () => {} : (line: string) => process.stderr.write(`${line}\n`);
  const f = bearerFetch(base, token);
  const res = await f(`${base}/api/cli/me`, { headers: { accept: "application/json" } });
  if (res.status === 401) throw new SignedOut(`This sign-in has expired or was signed out. ${opts.again}`);
  if (!res.ok) throw new Error(`Cannot reach ${base} (${res.status}).`);
  const me = (await res.json()) as { id: string; email: string };
  const s = new Session({ api: createApi({ base, fetch: f }), base, email: me.email, userId: me.id });
  await unlock(s, log, async () => {
    if (!opts.secret) throw new SignedOut(`Encryption was turned on after this sign-in. ${opts.again}`);
    return fromB64u(opts.secret);
  }, opts.again);
  return s;
}

async function unlock(s: Session, log: (line: string) => void, secretFor: (info: VaultInfo) => Promise<Uint8Array>, again?: string) {
  const { base, email: address } = s;
  s.pin = readPin(base, address);
  const info = await s.api.vault.get();
  assertKdfFloor(info.kdf);
  if (info.mode === "standard" && s.pin.pinned && process.env.OKANE_ACCEPT_STANDARD === "1") {
    writePin(base, address, null);
    s.pin = { pinned: false, full: false };
    log(`accepted: encryption is off for ${address}`);
  }
  s.observe(info.mode);
  if (info.mode !== "standard") {
    const secret = await secretFor(info);
    try {
      s.vault = await openVault(secret);
    } finally {
      wipe(secret);
    }
  }
  try {
    await s.load();
  } catch (e) {
    if (again && info.mode !== "standard" && /cannot decrypt/.test(e instanceof Error ? e.message : "")) {
      throw new SignedOut(`The saved key no longer opens your data; encryption may have been reset. ${again}`);
    }
    throw e;
  }
  log(`${info.mode === "standard" ? "standard" : `${info.mode}, unlocked`}: ${s.ledger.accounts.length} accounts, ${s.ledger.txs.length} transactions`);
}

export function cancellable() {
  const ctl = new AbortController();
  const onInt = () => {
    if (ctl.signal.aborted) process.exit(130);
    console.error("\ncancelling… (Ctrl-C again to quit now)");
    ctl.abort();
  };
  process.on("SIGINT", onInt);
  return { signal: ctl.signal, abort: () => ctl.abort(), dispose: () => process.off("SIGINT", onInt) };
}
