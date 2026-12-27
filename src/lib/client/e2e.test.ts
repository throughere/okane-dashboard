import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { plugin, type Subprocess } from "bun";
import { createServer } from "node:net";
import { sql } from "drizzle-orm";
import { compileModule } from "svelte/compiler";
import { hashPassword } from "better-auth/crypto";
import { createDb } from "#lib/database/db.ts";
import { localDay } from "#lib/time.ts";
import {
  KDF_DEFAULTS, b64u, deriveLogin, deriveMaster, fromB64u, newRecoveryKey, newVaultSecret, openVault, parseRecoveryKey,
  proofHash, randomSalt, recoveryKeys, unwrapSecret, vaultProof, wrapSecret,
} from "#lib/crypto/index.ts";
import { createApi, Forbidden, Unauthorized, type Api } from "./api.ts";
import { Downgrade, type Put } from "./codec.ts";
import * as c from "./commands/index.ts";

plugin({
  name: "svelte-runes",
  setup(b) {
    b.onLoad({ filter: /\.svelte\.ts$/ }, async (a) => {
      const ts = new Bun.Transpiler({ loader: "ts" }).transformSync(await Bun.file(a.path).text());
      return { contents: compileModule(ts, { filename: a.path, generate: "client" }).js.code, loader: "js" };
    });
  },
});

const { Keys, newAccount } = await import("./keys.svelte.ts");
const { DataStore, Stale } = await import("./store.svelte.ts");
const { Migration } = await import("#lib/components/vault/migration.svelte.ts");
const { startOpening, startSealing } = await import("#lib/components/vault/switch.ts");

const url = process.env.POSTGRES_DATABASE_URL;
const db = url ? createDb(url) : null;
const password = "correct horse battery staple";
const email = `e2e-${crypto.randomUUID().slice(0, 8)}@okane.test`;
const userId = `e2e${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
let server: Subprocess | null = null;
let base = "";
let api: Api;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });

async function waitFor(target: string) {
  for (let i = 0; i < 240; i++) {
    try {
      const r = await fetch(target, { redirect: "manual" });
      if (r.status < 500) return;
    } catch {}
    await Bun.sleep(500);
  }
  throw new Error("dev server did not start");
}

let signedInAs = "";

const withCookie = (cookie: string, answered: (path: string, method: string) => unknown = () => undefined) =>
  createApi({
    base,
    fetch: (async (input: string, init: RequestInit = {}) => {
      const res = await fetch(input, { ...init, headers: { ...(init.headers as object), cookie, origin: base } });
      await answered(new URL(input).pathname, init.method ?? "GET");
      return res;
    }) as typeof fetch,
  });

async function openTab(tabApi: Api) {
  const keys = new Keys(tabApi);
  await keys.init(userId, email);
  const data = new DataStore({ api: tabApi, keys });
  if (!(await data.load())) {
    await keys.unlock(password);
    await data.load();
  }
  return { api: tabApi, keys, data, migration: new Migration(data) };
}

type Tab = Awaited<ReturnType<typeof openTab>>;

async function everything(tab: Tab) {
  const fresh = await openTab(tab.api);
  expect(fresh.data.broken).toEqual([]);
  const out: Record<string, unknown> = {};
  for (const id of [...fresh.data.ids("readable"), ...fresh.data.ids("sealed")].sort()) {
    const d = fresh.data.get(id)!;
    const body = d.body ?? (await fresh.data.fetchBody(id));
    out[id] = { kind: d.kind, parentId: d.parentId, refId: d.refId, ext: d.ext, body: body instanceof Uint8Array ? [...body] : body };
  }
  return out;
}

async function vaultLogin() {
  const v = await api.vault.get();
  return deriveLogin(await deriveMaster(password, fromB64u(v.salt), v.kdf));
}

async function seal(tab: Tab, secret: Uint8Array, recovery: string) {
  const r = await startSealing(tab.api, await vaultLogin(), secret, recovery);
  await tab.keys.unlockWithKeys(await openVault(r.secret));
  tab.keys.observe(r.info.mode);
  return r;
}

async function move(tab: Tab, to: "sealed" | "readable") {
  const v = await tab.migration.run(to);
  if (!v) throw tab.migration.error;
  await tab.migration.catchUp(to);
  return v;
}

const opensWith = async (recovery: string) =>
  unwrapSecret((await api.vault.get()).wrappedRecovery!, (await recoveryKeys(parseRecoveryKey(recovery))).recoveryKek);

async function login(password: string): Promise<string> {
  const v = (await db!.execute(sql`select salt, kdf from vault where user_id = ${userId}`)).rows[0] as { salt: string; kdf: typeof KDF_DEFAULTS };
  const { authKey } = await deriveLogin(await deriveMaster(password, fromB64u(v.salt), v.kdf));
  const res = await fetch(`${base}/login`, {
    method: "POST",
    redirect: "manual",
    headers: { origin: base, accept: "application/json", "x-sveltekit-action": "true", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email, authKey }).toString(),
  });
  const cookies = res.headers.getSetCookie().map((x) => x.split(";")[0]);
  const out = (await res.json()) as { type: string };
  if (out.type !== "success" || !cookies.length) throw new Error(`login failed: ${res.status} ${JSON.stringify(out)}`);
  return cookies.join("; ");
}

async function cleanup() {
  if (!db) return;
  await db.execute(sql`delete from "user" where email = ${email}`);
}

describe.skipIf(!db)("end to end through the real API with a temporary user", () => {
  beforeAll(async () => {
    globalThis.localStorage?.clear();
    newAccount(email);
    await cleanup();
    const salt = b64u(randomSalt());
    const master = await deriveMaster(password, fromB64u(salt), KDF_DEFAULTS);
    const { authKey } = await deriveLogin(master);
    await db!.execute(sql`insert into "user" (id, name, email, email_verified, created_at, updated_at) values (${userId}, 'E2E', ${email}, true, now(), now())`);
    await db!.execute(sql`insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      values (${crypto.randomUUID()}, ${userId}, 'credential', ${userId}, ${await hashPassword(authKey)}, now(), now())`);
    await db!.execute(sql`insert into vault (user_id, salt, kdf) values (${userId}, ${salt}, ${JSON.stringify(KDF_DEFAULTS)}::jsonb)`);
    const port = await freePort();
    base = `http://localhost:${port}`;
    server = Bun.spawn(["bunx", "vite", "dev", "--port", String(port), "--strictPort", "--bypass-lock", "--host", "localhost"], {
      cwd: `${import.meta.dir}/../../..`,
      stdout: "ignore",
      stderr: "ignore",
    });
    await waitFor(`${base}/login`);
    signedInAs = await login(password);
    api = withCookie(signedInAs);
  }, 180_000);

  afterAll(async () => {
    server?.kill();
    await cleanup();
    const left = await db!.execute(sql`select count(*)::int as n from doc d join "user" u on u.id = d.user_id where u.email = ${email}`);
    expect((left.rows[0] as { n: number }).n).toBe(0);
    await db!.$client.end();
  });

  test("requests without a session are Unauthorized", async () => {
    await expect(createApi({ base }).docs.list()).rejects.toThrow(Unauthorized);
  });

  test("standard → encrypting → sealed writes → decrypting → standard", async () => {
    const keys = new Keys(api);
    await keys.init(userId, email);
    const data = new DataStore({ api, keys });
    expect(await data.load()).toBe(true);
    expect(data.status).toBe("ready");
    expect(data.count()).toBe(0);

    await data.commit(c.ensureCashConnection(data.ledger));
    await data.commit(c.ensureDefaultDashboard(data.ledger));
    const acct = data.ledger.accounts[0];
    await data.commit(c.createManualTransaction(data.ledger, { accountId: acct.id, date: "2026-02-03T10:00:00Z", amount: "-42.10", description: "Coffee", category: "Cafe" }));
    await data.commit(c.createCategory(data.ledger, { name: "Cafe" }));
    await data.commit(c.createRule(data.ledger, { name: "cafe", conditions: [{ field: "description", op: "contains", value: "coffee" }], setDescription: "Coffee shop" }));
    const t = data.ledger.txs[0];
    expect(t.description).toBe("Coffee shop");
    await data.commit(c.saveOverride(data.ledger, { id: t.id, date: t.doc.body.date, description: "Coffee shop", category: "Cafe", status: "booked", note: "hi", excluded: false }));
    expect(data.ledger.txById.get(t.id)!.doc.body.edit).toEqual({ note: "hi" });
    const raw = c.put("raw", { payload: { id: "x", amount: -4210 }, fetchedAt: "2026-02-03T10:00:00.000Z" }, { parentId: t.id });
    await data.commit(c.change([raw]));
    const asset = c.createAsset(data.ledger, c.assetFields({ name: "Mug", price: "100", currency: "980", transactionIds: [t.id] }), { bytes: new Uint8Array([9, 8, 7, 6]), type: "image/png" });
    await data.commit(asset);
    const photo = asset.puts.find((p) => p.kind === "photo")!;
    expect(await data.fetchBody(raw.id)).toEqual(raw.body);
    expect([...((await data.fetchBody(photo.id)) as Uint8Array)]).toEqual([9, 8, 7, 6]);
    expect(data.count("readable")).toBe(data.count());

    const stale = new DataStore({ api, keys });
    await stale.load();
    await data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "Wallet" }));
    await expect(stale.commit(c.renameAccount(stale.ledger, { id: acct.id, title: "Purse" }))).rejects.toThrow(Stale);
    expect(stale.rev(acct.id)).toBe(data.rev(acct.id));
    expect(stale.ledger.accountById.get(acct.id)!.body.title).toBe("Wallet");

    await data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "Purse" }));
    await stale.freshen();
    expect(stale.ledger.accountById.get(acct.id)!.body.title).toBe("Purse");
    const { version } = stale;
    await stale.freshen();
    expect(stale.version).toBe(version);
    setSystemTime(new Date(Date.now() + 86_400_000));
    await stale.freshen();
    expect(stale.ledger.today).toBe(localDay(new Date()));
    setSystemTime();
    await data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "Wallet" }));

    const [lost1, lost2] = ["Lamp", "Chair"].map((name) => c.createAsset(data.ledger, c.assetFields({ name, price: "1", currency: "980" })));
    for (const x of [lost1, lost2]) await data.commit(x);
    await stale.freshen();
    await data.commit(c.deleteAsset(data.ledger, { id: lost1.puts[0].id }));
    const rename = (l: typeof stale.ledger, ids: string[]) => c.change(ids.map((id) => { const d = l.assets.find((a) => a.id === id)!; return { ...d, body: { ...d.body, note: "x" } } as never; }), []);
    await expect(stale.commit(rename(stale.ledger, [lost1.puts[0].id, lost2.puts[0].id]))).rejects.toThrow("changed on another device");
    await data.commit(c.deleteAsset(data.ledger, { id: lost2.puts[0].id }));
    await expect(stale.commit(rename(stale.ledger, [lost2.puts[0].id]))).rejects.toThrow("deleted on another device");

    const cash = data.ledger.connections[0].id;
    let lost = true;
    const flaky = new DataStore({ keys, api: { ...api, docs: { ...api.docs, write: async (b) => {
      const r = await api.docs.write(b);
      if (!lost) return r;
      lost = false;
      throw new TypeError("fetch failed");
    } } } });
    await flaky.load();
    const tin = c.put("account", { ...acct.body, externalId: "manual:tin", title: "Tin" }, { parentId: cash, ext: "manual:tin" });
    const addTin = (l: typeof flaky.ledger) => (l.accountById.has(tin.id) ? c.none("Added") : c.change([tin], [], "Added"));
    await expect(flaky.run(addTin)).rejects.toThrow("fetch failed");
    expect((await flaky.run(addTin)).puts).toEqual([]);
    expect(flaky.ledger.accounts.filter((a) => a.body.title === "Tin").length).toBe(1);
    const rule = c.createRule(flaky.ledger, { name: "once", conditions: [{ field: "description", op: "contains", value: "zzz" }], setDescription: "Z" });
    await flaky.commit(rule);
    lost = true;
    const dropRule = (l: typeof flaky.ledger) => c.deleteRule(l, { id: rule.puts[0].id });
    await expect(flaky.run(dropRule)).rejects.toThrow("fetch failed");
    expect((await flaky.run(dropRule)).deletes).toEqual([]);
    expect(flaky.get(rule.puts[0].id)).toBeNull();
    const twin = c.put("account", { ...tin.body }, { parentId: cash, ext: "manual:tin" });
    await expect(data.run(() => c.change([twin], [], "Added"))).rejects.toThrow(Stale);
    expect(data.ledger.accountById.has(tin.id)).toBe(true);
    await data.commit(c.change([], [tin.id]));

    const mono = c.createConnection(data.ledger, { provider: "monobank", label: "" });
    await data.commit(mono);
    expect(data.ledger.connections.find((x) => x.id === mono.id)!.body.label).toBe("Monobank");

    const info = await api.vault.get();
    expect(info.mode).toBe("standard");
    const { authKey, passwordKek } = await deriveLogin(await deriveMaster(password, fromB64u(info.salt), info.kdf));
    const secret = newVaultSecret();
    const { recoveryKek, recoveryProof } = await recoveryKeys(parseRecoveryKey(newRecoveryKey()));
    const enc = await api.vault.encrypt({
      authKey,
      wrappedPassword: await wrapSecret(secret, passwordKek),
      wrappedRecovery: await wrapSecret(secret, recoveryKek),
      recoveryProofHash: await proofHash(recoveryProof),
      vaultProofHash: (await vaultProof(secret)).hash,
    });
    expect(enc.mode).toBe("encrypting");
    keys.observe(enc.mode);
    expect(keys.pinned).toBe(true);
    expect(keys.locked).toBe(true);
    await expect(data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "x" }))).rejects.toThrow("locked");
    await expect(keys.unlock("wrong password")).rejects.toThrow("Wrong password");
    const unlocked = await keys.unlock(password);
    expect(unlocked.authKey).toBe(authKey);
    expect(keys.locked).toBe(false);

    const before = new Map<string, unknown>();
    const all: Put[] = [];
    for (const kind of Object.keys(data.docs) as Put["kind"][])
      for (const d of data.docs[kind] ?? []) {
        const body = d.body ?? (await data.fetchBody(d.id));
        before.set(d.id, body instanceof Uint8Array ? [...body] : body);
        all.push({ ...(d as Put), body: body as never });
      }
    await data.commit(c.change(all));
    expect(data.count("sealed")).toBe(data.count());
    const readable = await api.docs.page({ state: "readable" });
    expect(readable.docs.length).toBe(0);

    const wire = (await api.docs.list()).docs;
    expect(wire.every((w) => w.body === "sealed" && w.data === undefined)).toBe(true);
    const wt = wire.find((w) => w.id === t.id)!;
    expect(wt.ext).not.toBe(t.doc.body.externalId);
    expect(JSON.stringify(wire).includes("Coffee")).toBe(false);

    await data.commit(c.createManualTransaction(data.ledger, { accountId: acct.id, date: "2026-02-04T10:00:00Z", amount: "-5", description: "Tea" }));

    const fresh = new DataStore({ api, keys });
    expect(await fresh.load()).toBe(true);
    expect(fresh.broken).toEqual([]);
    for (const [id, body] of before) {
      const got = fresh.get(id)!.body ?? (await fresh.fetchBody(id));
      expect(got instanceof Uint8Array ? [...got] : got).toEqual(body);
    }
    expect(fresh.ledger.txs.length).toBe(2);
    expect(fresh.ledger.txById.get(t.id)!.description).toBe("Coffee shop");
    expect(fresh.ledger.txs.some((x) => x.description === "Tea")).toBe(true);
    expect(fresh.get(t.id)!.ext).toBe(t.doc.body.externalId);

    expect(data.state(mono.id!)).toBe("sealed");

    const locked = new Keys(api);
    await locked.init(userId, email);
    const blind = new DataStore({ api, keys: locked });
    expect(await blind.load()).toBe(false);
    expect(blind.status).toBe("locked");

    keys.observe("standard");
    expect(keys.downgrade).toBe(true);
    await expect(data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "y" }))).rejects.toThrow(Downgrade);
    keys.observe("encrypting");
    expect(keys.downgrade).toBe(false);

    await expect(api.vault.decrypt({ authKey, vaultProof: (await vaultProof(newVaultSecret())).proof })).rejects.toThrow();
    const dec = await api.vault.decrypt({ authKey, vaultProof: (await vaultProof(secret)).proof });
    expect(dec.mode).toBe("decrypting");
    keys.observe(dec.mode);
    await expect(data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "z" }), { as: "readable" })).rejects.toThrow(Downgrade);
    keys.approveDecrypt();
    const back: Put[] = [];
    for (const kind of Object.keys(data.docs) as Put["kind"][])
      for (const d of data.docs[kind] ?? []) back.push({ ...(d as Put), body: (d.body ?? (await data.fetchBody(d.id))) as never });
    await data.commit(c.change(back), { as: "readable" });
    expect(data.count("readable")).toBe(data.count());
    const done = await api.vault.finish();
    expect(done.mode).toBe("standard");
    expect(done.wrappedPassword).toBeNull();
    keys.observe(done.mode);
    expect(keys.pinned).toBe(false);
    expect(keys.downgrade).toBe(false);
    await data.commit(c.renameAccount(data.ledger, { id: acct.id, title: "Plain" }));
    const final = await api.docs.get(acct.id);
    expect(final.body).toBe("readable");
    expect((final.data as { title: string }).title).toBe("Plain");
  }, 120_000);

  test("500 records changed in another tab at once are read again", async () => {
    const one = await openTab(api);
    const names = Array.from({ length: 500 }, (_, i) => c.put("group", { name: `Group ${i}`, color: null, sort: i, kind: "expense" } as never));
    await one.data.commit(c.change(names));
    const two = await openTab(api);
    const docs = names.map((g) => one.data.get(g.id)!);
    await one.data.commit(c.change(docs));
    await expect(two.data.commit(c.change(docs))).rejects.toThrow(Stale);
    expect(names.every((g) => two.data.rev(g.id) === 2)).toBe(true);
    await two.data.commit(c.change([], names.map((g) => g.id)));
  }, 60_000);

  for (const [name, reload] of [["pressing again", false], ["reloading the page", true]] as const)
    for (const odd of [0, 1])
      test(`every second answer lost while turning encryption on and off, ${name} (${odd})`, async () => {
        let n = odd;
        let lost = 0;
        const lossy = withCookie(signedInAs, (_, method) => {
          if (method !== "POST" || n++ % 2) return;
          lost++;
          throw new TypeError("fetch failed");
        });
        let tab = await openTab(lossy);
        const before = await everything(tab);
        expect(Object.keys(before).length).toBeGreaterThan(8);

        const again = async <T>(fn: () => Promise<T>): Promise<T> => {
          for (let i = 0; ; i++) {
            try {
              return await fn();
            } catch (e) {
              expect(e).toBeInstanceOf(TypeError);
              expect(i).toBeLessThan(30);
              if (reload && tab.keys.mode !== "standard") tab = await openTab(lossy);
            }
          }
        };

        const secret = newVaultSecret();
        const recovery = newRecoveryKey();
        const r = await again(() => seal(tab, secret, recovery));
        expect([...r.secret]).toEqual([...secret]);
        expect((await again(() => (tab.keys.mode === "encrypted" ? api.vault.get() : move(tab, "sealed")))).mode).toBe("encrypted");
        expect((await api.docs.page({ state: "readable" })).docs.length).toBe(0);
        expect([...(await opensWith(recovery))]).toEqual([...secret]);
        expect(await everything(tab)).toEqual(before);
        if (!reload) expect(tab.data.count("readable")).toBe(0);

        await again(async () => {
          const v = await startOpening(tab.api, await vaultLogin(), await api.vault.get());
          tab.keys.observe(v.mode);
        });
        const off = await again(async () => {
          if (tab.keys.mode === "standard") return api.vault.get();
          tab.keys.approveDecrypt();
          return move(tab, "readable");
        });
        expect(off.mode).toBe("standard");
        expect(off.wrappedPassword).toBeNull();
        expect(await everything(tab)).toEqual(before);
        expect(tab.keys.downgrade).toBe(false);
        expect(lost).toBeGreaterThan(6);
        const acct = tab.data.ledger.accounts[0];
        await again(() => tab.data.commit(c.renameAccount(tab.data.ledger, { id: acct.id, title: `Plain ${name} ${odd}` })));
      }, 120_000);

  test("two tabs turning encryption on and off at once", async () => {
    const one = await openTab(api);
    const two = await openTab(api);
    const before = await everything(one);
    const first = newRecoveryKey();
    const second = newRecoveryKey();
    const a = await seal(one, newVaultSecret(), first);
    const b = await seal(two, newVaultSecret(), second);
    expect([...b.secret]).toEqual([...a.secret]);
    expect([...(await opensWith(second))]).toEqual([...a.secret]);
    await expect(opensWith(first)).rejects.toThrow();
    const on = await Promise.all([move(one, "sealed"), move(two, "sealed")]);
    expect(on.map((v) => v.mode)).toEqual(["encrypted", "encrypted"]);
    expect(await everything(one)).toEqual(before);
    for (const t of [one, two]) expect(t.data.count("readable")).toBe(0);

    const known = await api.vault.get();
    for (const t of [one, two]) {
      const v = await startOpening(t.api, await vaultLogin(), known);
      expect(v.mode).toBe("decrypting");
      t.keys.observe(v.mode);
      t.keys.approveDecrypt();
    }
    const off = await Promise.all([move(one, "readable"), move(two, "readable")]);
    expect(off.map((v) => v.mode)).toEqual(["standard", "standard"]);
    expect(await everything(one)).toEqual(before);
    for (const t of [one, two]) {
      expect(t.keys.vault).toBeNull();
      const acct = t.data.ledger.accounts[0];
      await t.data.commit(c.renameAccount(t.data.ledger, { id: acct.id, title: "Both" })).catch(() => t.data.commit(c.renameAccount(t.data.ledger, { id: acct.id, title: "Both" })));
    }
  }, 120_000);

  test("a tab that turns encryption on stops when it is being turned off elsewhere", async () => {
    const one = await openTab(api);
    const before = await everything(one);
    await seal(one, newVaultSecret(), newRecoveryKey());
    await startOpening(api, await vaultLogin(), await api.vault.get());
    const v = await one.migration.run("sealed");
    expect(v?.mode).toBe("decrypting");
    one.keys.approveDecrypt();
    expect((await move(one, "readable")).mode).toBe("standard");
    expect(await everything(one)).toEqual(before);
  }, 60_000);

  test("a change made while encryption is being turned on or off is kept", async () => {
    let edit: (() => Promise<unknown>) | null = null;
    const busy = withCookie(signedInAs, async (path, method) => {
      const now = edit;
      if (method !== "GET" || path !== "/api/docs" || !now) return;
      edit = null;
      await now();
    });
    const tab = await openTab(busy);
    const acct = tab.data.ledger.accounts[0];
    const rename = (title: string) => tab.data.commit(c.renameAccount(tab.data.ledger, { id: acct.id, title }));
    const title = async () => (await openTab(api)).data.ledger.accountById.get(acct.id)!.body.title;
    const page = busy.docs.page;
    let next = "";
    busy.docs.page = async (q) => {
      if (q.kind === "account" && next) {
        const title = next;
        next = "";
        edit = () => rename(title);
      }
      return page(q);
    };
    await seal(tab, newVaultSecret(), newRecoveryKey());
    next = "While turning on";
    expect((await move(tab, "sealed")).mode).toBe("encrypted");
    expect(next).toBe("");
    expect(await title()).toBe("While turning on");
    tab.keys.observe((await startOpening(busy, await vaultLogin(), await api.vault.get())).mode);
    tab.keys.approveDecrypt();
    next = "While turning off";
    expect((await move(tab, "readable")).mode).toBe("standard");
    expect(next).toBe("");
    expect(await title()).toBe("While turning off");
  }, 60_000);

  test("a recovery key works until a new one is confirmed", async () => {
    const open = createApi({ base });
    const first = await recoveryKeys(parseRecoveryKey(newRecoveryKey()));
    const second = await recoveryKeys(parseRecoveryKey(newRecoveryKey()));
    const secret = newVaultSecret();
    const proof = (await vaultProof(secret)).proof;
    const wrong = await deriveLogin(await deriveMaster("wrong password", fromB64u((await api.vault.get()).salt), KDF_DEFAULTS));
    await expect(api.vault.check(wrong.authKey)).rejects.toThrow(Forbidden);
    await expect(open.vault.check(wrong.authKey)).rejects.toThrow(Unauthorized);
    const login0 = await deriveLogin(await deriveMaster(password, fromB64u((await api.vault.get()).salt), KDF_DEFAULTS));
    expect(await api.vault.check(login0.authKey)).toEqual({ ok: true });
    await api.vault.encrypt({
      authKey: login0.authKey,
      wrappedPassword: await wrapSecret(secret, login0.passwordKek),
      wrappedRecovery: await wrapSecret(secret, first.recoveryKek),
      recoveryProofHash: await proofHash(first.recoveryProof),
      vaultProofHash: (await vaultProof(secret)).hash,
    });

    const recover = async (key: typeof first, next: string) => {
      const salt = randomSalt();
      const fresh = await deriveLogin(await deriveMaster(next, salt, KDF_DEFAULTS));
      await open.vault.recover({
        email, recoveryProof: key.recoveryProof, newAuthKey: fresh.authKey, salt: b64u(salt), kdf: KDF_DEFAULTS,
        wrappedPassword: await wrapSecret(secret, fresh.passwordKek), vaultProof: proof,
      });
      return fresh.authKey;
    };
    const opens = async (key: typeof first) => unwrapSecret((await open.vault.recovery(email)).wrappedRecovery, key.recoveryKek).then(() => true, () => false);

    await recover(first, "second password");
    expect(await opens(first)).toBe(true);
    const authKey = await recover(first, "third password");
    const mine = withCookie(await login("third password"));
    expect((await mine.vault.get()).hasRecovery).toBe(true);

    await mine.vault.recoveryKey({
      authKey, vaultProof: proof,
      wrappedRecovery: await wrapSecret(secret, second.recoveryKek),
      recoveryProofHash: await proofHash(second.recoveryProof),
    });
    expect(await opens(first)).toBe(false);
    expect(await opens(second)).toBe(true);
    await expect(recover(first, "fourth password")).rejects.toThrow(Forbidden);
    await login("third password");
  }, 60_000);
});
