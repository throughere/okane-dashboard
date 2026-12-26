import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { plugin, type Subprocess } from "bun";
import { createServer } from "node:net";
import { sql } from "drizzle-orm";
import { compileModule } from "svelte/compiler";
import { hashPassword } from "better-auth/crypto";
import { createDb } from "#lib/database/db.ts";
import {
  KDF_DEFAULTS, b64u, deriveLogin, deriveMaster, fromB64u, newRecoveryKey, newVaultSecret, parseRecoveryKey,
  proofHash, randomSalt, recoveryKeys, vaultProof, wrapSecret,
} from "#lib/crypto/index.ts";
import { createApi, Unauthorized, type Api } from "./api.ts";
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

async function login(): Promise<string> {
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
    const cookie = await login();
    api = createApi({ base, fetch: ((input: string, init: RequestInit = {}) => fetch(input, { ...init, headers: { ...(init.headers as object), cookie, origin: base } })) as typeof fetch });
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
    await data.commit(c.saveOverride(data.ledger, { id: t.id, date: t.doc.body.date, amount: "", description: "Coffee shop", category: "Cafe", status: "booked", note: "hi", excluded: false }));
    expect(data.ledger.txById.get(t.id)!.doc.body.edit).toEqual({ note: "hi" });
    const raw = c.put("raw", { payload: { id: "x", amount: -4210 }, fetchedAt: "2026-02-03T10:00:00.000Z" }, { parentId: t.id });
    await data.commit(c.change([raw]));
    const asset = c.createAsset(data.ledger, c.assetFields({ name: "Mug", price: "100", transactionIds: [t.id] }), { bytes: new Uint8Array([9, 8, 7, 6]), type: "image/png" });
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
    await expect(keys.unlock("wrong password")).rejects.toThrow("Password is incorrect.");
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
});
