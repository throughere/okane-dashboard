import { createInterface } from "node:readline";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse as devalue } from "devalue";
import { assertKdfFloor, deriveLogin, deriveMaster, fromB64u, openVault, unwrapSecret, wipe, type Vault } from "#lib/crypto/index.ts";
import {
  ApiError, Conflict, createApi, ReloadRequired, TooLarge, Unauthorized, type Api, type Mode, type VaultInfo, type WirePut,
} from "#lib/client/api.ts";
import { decode, Downgrade, encode, HEAVY, Locked, SealError, writeState, type Ctx, type Put } from "#lib/client/codec.ts";
import { planChange } from "#lib/client/commands/util.ts";
import { count } from "#lib/count.ts";
import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import type { Docs, Kind, Rate, Store } from "#lib/engine/model.ts";
import type { Commit, Plan } from "#lib/bank/plan.ts";

export class UsageError extends Error {}

const ORDER: Kind[] = [
  "connection", "account", "transaction", "raw", "group", "category",
  "rule", "dashboard", "widget", "placement", "asset", "regular", "settings", "photo",
];

const NAMED: Partial<Record<Kind, string>> = {
  connection: "connection", account: "account", transaction: "transaction", group: "group", category: "category", rule: "rule",
  dashboard: "dashboard", widget: "widget", asset: "thing", regular: "regular payment",
};

const NO_SIGN_IN = "Couldn’t sign in. Try again.";

export const listed = (parts: string[]) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

const CHUNK = 500;
const CHUNK_BYTES = 4 * 1024 * 1024;

type Change = { puts: Put[]; deletes: string[] };

export function errorText(e: unknown): string {
  if (e instanceof ReloadRequired) return "Okane was updated. Download okane.mjs again.";
  if (e instanceof Unauthorized) return "Your sign-in has expired. Sign in again.";
  if (e instanceof Locked) return "Your data is locked. Sign in again.";
  if (e instanceof Downgrade) return "Encryption was turned off. Nothing was saved.";
  if (e instanceof SealError) return "Couldn’t encrypt your data. Nothing was saved.";
  if (e instanceof TooLarge && !/^Storage/.test(e.message)) return "Too big to save";
  if (e instanceof ApiError && typeof e.body.error !== "string") return "Something went wrong. Try again.";
  if (e instanceof SyntaxError) return "This address didn’t answer like Okane does. Check it and try again.";
  const text = e instanceof Error ? e.message : String(e);
  return /^(kdf|vault|seal|encoding): /.test(text) ? NO_SIGN_IN : text;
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
  if (!pw) throw new Error("Enter your password");
  return pw;
}

export async function send(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    const url = input instanceof Request ? input.url : String(input);
    throw new Error(`Couldn’t reach ${new URL(url).origin}. Check the address and your internet.`);
  }
}

function jarFetch(base: string, jar: Map<string, string>): typeof fetch {
  const f = async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    headers.set("origin", base);
    const res = await send(input, { ...init, headers, redirect: "manual" });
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
    throw new Error(`Couldn’t read ${pinsFile()}. Fix or delete it.`);
  }
}

function readPin(base: string, email: string): Pin {
  const p = readPins()[base]?.[email];
  return { pinned: p?.pinned === true, full: p?.full === true };
}

function writePin(base: string, email: string, pin: Pin | null) {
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
    throw new Error(NO_SIGN_IN);
  }
  const data = (result.data ? devalue(result.data) : {}) as { userId?: unknown; error?: unknown } | null;
  if (result.type === "success" && typeof data?.userId === "string") return { userId: data.userId };
  return { error: typeof data?.error === "string" ? data.error : NO_SIGN_IN };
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
  #docs = new Map<string, Put>();
  #revs = new Map<string, number>();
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
          ? "Encryption was on and now it’s off. Nothing was read or saved. If you turned it off yourself, run once with OKANE_ACCEPT_STANDARD=1."
          : "Encryption is being turned off. Finish it in the browser first.",
      );
    }
  }

  get(id: string): Put | null {
    return this.#docs.get(id) ?? null;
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
    if (list.docs.some((d) => d.body === "sealed") && !this.vault) throw new Locked();
    const ctx = this.ctx();
    this.#docs.clear();
    this.#revs.clear();
    let missing = 0;
    for (let i = 0; i < list.docs.length; i += 250) {
      const part = list.docs.slice(i, i + 250);
      const out = await Promise.allSettled(part.map((w) => decode(w, ctx)));
      out.forEach((r, j) => {
        const w = part[j];
        if (r.status === "fulfilled") {
          this.#docs.set(w.id, r.value);
          this.#revs.set(w.id, w.rev);
        } else if (r.reason instanceof ReloadRequired) throw r.reason;
        else missing++;
      });
    }
    if (this.vault && missing && missing === list.docs.length) throw new Error("Your data couldn’t be opened with this sign-in. Sign in again.");
    if (missing) process.stderr.write(`${count(missing, "item")} couldn’t be read and ${missing === 1 ? "is" : "are"} missing\n`);
    this.rates = rates.rates;
    this.#dirty();
  }

  async refreshRates() {
    const { added } = await this.api.rates.refresh();
    this.rates = (await this.api.rates.list()).rates;
    this.#dirty();
    return added;
  }

  change(plan: Plan): Change {
    return planChange(plan, (id) => this.get(id)?.createdAt);
  }

  commitPlan: Commit = (plan) => this.commit(this.change(plan));

  #within(ids: string[]): Set<string> {
    const kids = new Map<string, string[]>();
    for (const d of this.#docs.values()) {
      for (const link of [d.parentId, d.refId]) if (link) kids.set(link, [...(kids.get(link) ?? []), d.id]);
    }
    const all = new Set<string>();
    const stack = ids.filter((id) => this.#revs.has(id));
    while (stack.length) {
      const id = stack.pop()!;
      if (all.has(id)) continue;
      all.add(id);
      stack.push(...(kids.get(id) ?? []));
    }
    return all;
  }

  would(plan: Plan): string {
    const words = (verb: string, kinds: Kind[]) => {
      const parts = Object.entries(NAMED).map(([k, name]) => [name, kinds.filter((x) => x === k).length] as const).filter(([, n]) => n);
      return parts.length ? [`${verb} ${listed(parts.map(([name, n]) => count(n, name)))}`] : [];
    };
    const kept = new Set(plan.puts.map((p) => p.id));
    const gone = [...this.#within(plan.deletes)].filter((id) => !kept.has(id)).map((id) => this.#docs.get(id)!.kind);
    const all = [
      ...words("add", plan.puts.filter((p) => !this.#docs.has(p.id)).map((p) => p.kind)),
      ...words("change", plan.puts.filter((p) => this.#docs.has(p.id)).map((p) => p.kind)),
      ...words("delete", gone),
    ];
    const other = plan.puts.length || plan.deletes.length ? (plan.puts.some((p) => p.kind === "settings") ? "change the settings" : "change the dashboard") : "change nothing";
    return `Would ${listed(all) || other}. Nothing saved.`;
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
        if (e instanceof Conflict) throw new Error("Your data was changed on another device. Nothing more was saved. Try again.");
        throw e;
      }
      this.#apply(b.puts.map(([p]) => p), b.deletes, revs);
      Object.assign(all, revs);
    }
    return all;
  }

  #apply(puts: Put[], deletes: string[], revs: Record<string, number>) {
    const at = new Date().toISOString();
    for (const p of puts) {
      const prev = this.#docs.get(p.id);
      this.#docs.set(p.id, { ...p, body: (HEAVY.includes(p.kind) ? null : p.body) as never, createdAt: prev?.createdAt ?? p.createdAt, updatedAt: at });
      if (revs[p.id] != null) this.#revs.set(p.id, revs[p.id]);
    }
    for (const id of this.#within(deletes)) {
      this.#docs.delete(id);
      this.#revs.delete(id);
    }
    this.#dirty();
  }
}

export async function signIn(email: string, opts: { base: string; password: string }): Promise<Session> {
  const { base } = opts;
  const address = email.trim().toLowerCase();
  const jar = new Map<string, string>();
  const f = jarFetch(base, jar);
  const api = createApi({ base, fetch: f });

  const pre = await api.vault.prelogin(address);
  assertKdfFloor(pre.kdf);
  const master = await deriveMaster(opts.password, fromB64u(pre.salt), pre.kdf);
  let login: Awaited<ReturnType<typeof deriveLogin>>;
  try {
    login = await deriveLogin(master);
  } finally {
    wipe(master);
  }

  const r = await loginForm(f, base, address, login.authKey);
  if ("error" in r) throw new Error(r.error);
  if (!jar.size) throw new Error(NO_SIGN_IN);

  const s = new Session({ api, base, email: address, userId: r.userId });
  await unlock(s, async (info) => {
    if (!info.wrappedPassword) throw new Error(NO_SIGN_IN);
    try {
      return await unwrapSecret(info.wrappedPassword, login.passwordKek);
    } catch {
      throw new Error("Wrong password");
    }
  });
  return s;
}

function bearerFetch(base: string, token: string): typeof fetch {
  const f = async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    headers.set("origin", base);
    return send(input, { ...init, headers, redirect: "manual" });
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

export async function tokenSession(opts: { base: string; token: string; secret?: string | null; again: string }): Promise<Session> {
  const { base, token } = opts;
  const f = bearerFetch(base, token);
  const res = await f(`${base}/api/cli/me`, { headers: { accept: "application/json" } });
  if (res.status === 401) throw new Error(`Your sign-in has expired. ${opts.again}`);
  if (!res.ok) throw new Error(`${base} didn’t answer. Try again later.`);
  const me = (await res.json()) as { id: string; email: string };
  const s = new Session({ api: createApi({ base, fetch: f }), base, email: me.email, userId: me.id });
  await unlock(s, async () => {
    if (!opts.secret) throw new Error(`Encryption was turned on. ${opts.again}`);
    return fromB64u(opts.secret);
  });
  return s;
}

async function unlock(s: Session, secretFor: (info: VaultInfo) => Promise<Uint8Array>) {
  s.pin = readPin(s.base, s.email);
  const info = await s.api.vault.get();
  assertKdfFloor(info.kdf);
  if (info.mode === "standard" && s.pin.pinned && process.env.OKANE_ACCEPT_STANDARD === "1") {
    writePin(s.base, s.email, null);
    s.pin = { pinned: false, full: false };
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
  await s.load();
}
