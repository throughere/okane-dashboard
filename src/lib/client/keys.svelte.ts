import {
  assertKdfFloor,
  deriveLogin,
  deriveMaster,
  fromB64u,
  openVault,
  unwrapSecret,
  wipe,
  type Vault,
} from "#lib/crypto/index.ts";
import { api as defaultApi, type Api, type Mode, type VaultInfo } from "./api.ts";
import type { Ctx } from "./codec.ts";

export class KeyError extends Error {}

type Pin = { pinned: boolean; decrypting: boolean; full: boolean; ok: boolean };
type Saved = { dataKey: CryptoKey; extKey: CryptoKey; epoch?: number };

const NONE: Pin = { pinned: false, decrypting: false, full: false, ok: false };
const SEEN = "okane:seen";
const ACCOUNT = "okane:account";
const PIN = (email: string) => `okane:pin:${norm(email)}`;
const DB = "okane";
const STORE = "keys";

export const norm = (email: string) => email.trim().toLowerCase();

const mem = new Map<string, string>();

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function get(key: string): string | null {
  const s = storage();
  if (!s) return mem.get(key) ?? null;
  try {
    return s.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string | null) {
  const s = storage();
  if (!s) {
    if (value == null) mem.delete(key);
    else mem.set(key, value);
    return;
  }
  try {
    if (value == null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {}
}

function readPin(email: string): Pin {
  try {
    const raw = get(PIN(email));
    const p = raw ? (JSON.parse(raw) as Partial<Pin>) : {};
    return { pinned: p.pinned === true, decrypting: p.decrypting === true, full: p.full === true, ok: p.ok === true };
  } catch {
    return { ...NONE };
  }
}

function writePin(email: string, p: Pin) {
  set(PIN(email), p.pinned || p.decrypting || p.full || p.ok ? JSON.stringify(p) : null);
}

export function signedIn(email: string) {
  set(ACCOUNT, norm(email));
}

export function newAccount(email: string) {
  signedIn(email);
  const p = readPin(email);
  if (!p.pinned) writePin(email, { ...NONE, ok: true });
}

export function moveAccount(from: string, to: string) {
  if (norm(from) === norm(to)) return;
  const p = readPin(from);
  const q = readPin(to);
  writePin(to, {
    pinned: p.pinned || q.pinned,
    decrypting: (p.decrypting || !p.pinned) && (q.decrypting || !q.pinned) && (p.decrypting || q.decrypting),
    full: p.full || q.full,
    ok: p.ok && (q.ok || !q.pinned),
  });
  set(PIN(from), null);
  if (get(ACCOUNT) === norm(from)) set(ACCOUNT, norm(to));
}

function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const factory = globalThis.indexedDB;
  if (!factory) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const open = factory.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export class Keys {
  userId = $state<string | null>(null);
  mode = $state<Mode>("standard");
  vault = $state.raw<Vault | null>(null);
  pinned = $state(false);
  seenOnly = $state(false);
  decrypting = $state(false);
  full = $state(false);
  remembered = $state(false);
  busy = $state(false);

  encrypted = $derived(this.mode !== "standard");
  locked = $derived(this.mode !== "standard" && !this.vault);
  downgrade = $derived(this.mode === "standard" && this.pinned && !this.decrypting);

  #api: Api;
  #emails: string[] = [];

  constructor(api: Api = defaultApi) {
    this.#api = api;
  }

  get emails() {
    return [...this.#emails];
  }

  async init(userId: string, email: string, mode?: Mode) {
    if (this.userId !== userId) {
      this.vault = null;
      this.remembered = false;
    }
    this.userId = userId;
    const local = get(ACCOUNT);
    this.#emails = [...new Set([norm(email), ...(local ? [local] : [])].filter(Boolean))];
    this.#read();
    if (mode) this.observe(mode);
    if (!this.vault) {
      const saved = await idb<Saved>("readonly", (s) => s.get(userId)).catch(() => undefined);
      if (saved?.dataKey && saved?.extKey && this.userId === userId) {
        set(SEEN, "1");
        const own = this.#own();
        if (!own.pinned) this.#write({ pinned: true, decrypting: false, full: own.full, ok: false });
        const info = await this.#api.vault.get().catch(() => null);
        if (this.userId !== userId) return;
        if (info) this.observe(info.mode);
        if (info && typeof saved.epoch === "number" && saved.epoch === info.epoch) {
          this.vault = { dataKey: saved.dataKey, extKey: saved.extKey };
          this.remembered = true;
        } else if (info) {
          await idb("readwrite", (s) => s.delete(userId)).catch(() => undefined);
        }
      }
    }
  }

  #own(): Pin {
    const list = this.#emails.map(readPin);
    if (!list.length) return { ...NONE };
    const pinned = list.some((p) => p.pinned);
    return {
      pinned,
      decrypting: list.some((p) => p.decrypting) && list.every((p) => p.decrypting || !p.pinned),
      full: list.some((p) => p.full),
      ok: list.every((p) => p.ok),
    };
  }

  #read() {
    const own = this.#own();
    const seen = get(SEEN) === "1";
    this.pinned = own.pinned || (seen && !own.ok);
    this.seenOnly = !own.pinned && this.pinned;
    this.decrypting = own.decrypting;
    this.full = own.full;
  }

  #write(p: Pin) {
    for (const e of this.#emails) writePin(e, p);
    this.#read();
  }

  observe(mode: Mode) {
    this.mode = mode;
    if (!this.userId || !this.#emails.length) return;
    const own = this.#own();
    if (mode === "encrypted" || mode === "encrypting") {
      set(SEEN, "1");
      const full = own.full || mode === "encrypted";
      if (!own.pinned || own.decrypting || own.ok || own.full !== full) this.#write({ pinned: true, decrypting: false, full, ok: false });
      else this.#read();
    } else if (mode === "standard" && own.decrypting) {
      this.#write({ pinned: false, decrypting: false, full: false, ok: true });
      this.vault = null;
      this.remembered = false;
      const id = this.userId;
      void idb("readwrite", (s) => s.delete(id)).catch(() => undefined);
    } else this.#read();
  }

  approveDecrypt() {
    if (this.mode !== "decrypting") throw new KeyError("Encryption is not being turned off.");
    const own = this.#own();
    this.#write({ ...own, decrypting: true, ok: false });
  }

  acceptStandard() {
    if (this.mode !== "standard") throw new KeyError("Encryption is still on.");
    this.#write({ pinned: false, decrypting: false, full: false, ok: true });
  }

  ctx(): Ctx {
    if (!this.userId) throw new KeyError("Not signed in.");
    return {
      userId: this.userId,
      mode: this.mode,
      vault: this.vault,
      pinned: this.pinned,
      decrypting: this.decrypting,
      full: this.full,
    };
  }

  async unlock(password: string, opts: { remember?: boolean; info?: VaultInfo } = {}): Promise<{ authKey: string }> {
    this.busy = true;
    try {
      const v = opts.info ?? (await this.#api.vault.get());
      this.observe(v.mode);
      if (!v.wrappedPassword) throw new KeyError("Encryption is off for this account.");
      assertKdfFloor(v.kdf);
      const master = await deriveMaster(password, fromB64u(v.salt), v.kdf);
      let login: Awaited<ReturnType<typeof deriveLogin>>;
      try {
        login = await deriveLogin(master);
      } finally {
        wipe(master);
      }
      let secret: Uint8Array;
      try {
        secret = await unwrapSecret(v.wrappedPassword, login.passwordKek);
      } catch {
        throw new KeyError("Password is incorrect.");
      }
      try {
        await this.unlockWithKeys(await openVault(secret), { ...opts, epoch: v.epoch });
      } finally {
        wipe(secret);
      }
      return { authKey: login.authKey };
    } finally {
      this.busy = false;
    }
  }

  async unlockWithKeys(vault: Vault, opts: { remember?: boolean; epoch?: number } = {}) {
    this.vault = vault;
    if (opts.remember) await this.remember(opts.epoch);
  }

  async remember(epoch?: number) {
    if (!this.userId || !this.vault) throw new KeyError("Unlock first.");
    const { dataKey, extKey } = this.vault;
    if (dataKey.extractable || extKey.extractable) throw new KeyError("Only non-extractable keys can be remembered.");
    const userId = this.userId;
    const at = typeof epoch === "number" ? epoch : (await this.#api.vault.get()).epoch;
    if (typeof at !== "number") throw new KeyError("The server did not say which key version is current.");
    await idb("readwrite", (s) => s.put({ dataKey, extKey, epoch: at } satisfies Saved, userId));
    this.remembered = !!globalThis.indexedDB;
  }

  async forget() {
    const userId = this.userId;
    this.lock();
    if (userId) await idb("readwrite", (s) => s.delete(userId)).catch(() => undefined);
    this.remembered = false;
  }

  lock() {
    this.vault = null;
  }
}

export const keys = new Keys();
