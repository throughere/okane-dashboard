import { describe, expect, test } from "bun:test";
import { extId, fromB64u, newVaultSecret, openVault, type Vault } from "#lib/crypto/index.ts";
import { STEPS, upgrade, version } from "#lib/docs/upgrade.ts";
import { ReloadRequired, type WireDoc, type WirePut } from "./api.ts";
import { decode, Downgrade, encode, Locked, metaOf, openBody, readableOk, SealError, Unsealed, writeState, type Ctx, type Put } from "./codec.ts";
import { put } from "./commands/util.ts";

const userId = "user-test-1";
const vault: Vault = await openVault(newVaultSecret());

const conn = put("connection", { provider: "monobank", label: "Mono", lastSyncedAt: null });
const acct = put(
  "account",
  { title: "Black", type: "black", currency: 980, externalId: "acc-1" },
  { parentId: conn.id },
);
const tx = put(
  "transaction",
  {
    externalId: "tx-ext-1", date: "2026-01-02T03:04:05.000Z", amount: -12345, currency: 980,
    originalAmount: null, originalCurrency: null, description: "Кава ☕", mcc: 5814, category: "Cafe",
    status: "booked", commission: null, edit: { note: "hi", excluded: false },
  },
  { parentId: acct.id },
);
const dash = put("dashboard", { name: "Main", range: null, currency: 980, sort: 0, isDefault: false });
const widget = put("widget", { name: "W", config: { v: 1 }, updatedAt: "2026-01-01T00:00:00.000Z" });
const place = put("placement", { sort: 0, w: 6 }, { parentId: dash.id, refId: widget.id });
const photo = put("photo", new Uint8Array([1, 2, 3, 250, 0, 9]), { parentId: crypto.randomUUID() });
const all: Put[] = [conn, acct, tx, dash, widget, place, photo];

const standard: Ctx = { userId, mode: "standard", vault: null };
const encrypted: Ctx = { userId, mode: "encrypted", vault, pinned: true };

const wire = (p: WirePut, rev = 1): WireDoc => ({
  ...p,
  rev,
  body: p.sealed ? "sealed" : "readable",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const plain = (d: Put) => ({ ...d, body: d.body instanceof Uint8Array ? [...d.body] : d.body, createdAt: "", updatedAt: "" });

describe("codec", () => {
  test("readable round trip in standard mode", async () => {
    for (const d of all) {
      const w = await encode(d, standard, { rev: 3 });
      expect(w.sealed).toBeUndefined();
      expect(w.rev).toBe(3);
      expect(w.ext).toBe(d.ext);
      if (d.kind === "photo") expect(w.bin).toBeString();
      else expect(w.data).toEqual(d.body);
      const back = await decode(wire(w), standard);
      expect(plain(back)).toEqual(plain(d));
    }
  });

  test("sealed round trip in encrypted mode", async () => {
    for (const d of all) {
      const w = await encode(d, encrypted);
      expect(w.data).toBeUndefined();
      expect(w.bin).toBeUndefined();
      expect(w.sealed).toBeString();
      const raw = fromB64u(w.sealed!);
      expect(raw[0]).toBe(1);
      expect((raw.length - 29) % (d.kind === "photo" ? 4096 : 64)).toBe(0);
      expect(w.ext).toBe(d.ext == null ? null : await extId(vault.extKey, d.ext));
      if (d.ext) expect(w.ext).not.toBe(d.ext);
      const back = await decode(wire(w), encrypted);
      expect(plain(back)).toEqual(plain(d));
    }
  });

  test("placement and account exts derive from the body when sealed", async () => {
    expect(place.ext).toBe(widget.id);
    expect(acct.ext).toBe("acc-1");
    expect(tx.ext).toBe("tx-ext-1");
    const back = await decode(wire(await encode(place, encrypted)), encrypted);
    expect(back.ext).toBe(widget.id);
  });

  test("sealed bodies are bound to owner, id, kind and parent", async () => {
    const w = wire(await encode(tx, encrypted));
    await expect(decode(w, { ...encrypted, userId: "someone-else" })).rejects.toThrow();
    await expect(decode({ ...w, id: crypto.randomUUID() }, encrypted)).rejects.toThrow();
    await expect(decode({ ...w, parentId: crypto.randomUUID() }, encrypted)).rejects.toThrow();
    await expect(decode(w, { ...encrypted, vault: await openVault(newVaultSecret()) })).rejects.toThrow();
  });

  test("switching modes: sealed while encrypting and decrypting, both readable and sealed decode", async () => {
    for (const mode of ["encrypting", "decrypting", "encrypted"] as const) {
      expect(writeState({ userId, mode, vault })).toBe("sealed");
      const w = await encode(tx, { userId, mode, vault });
      expect(w.sealed).toBeString();
    }
    const readable = wire(await encode(tx, standard));
    const back = await decode(readable, { userId, mode: "encrypting", vault });
    expect(back.body).toEqual(tx.body);
    const out = await encode(tx, { userId, mode: "decrypting", vault, pinned: true, decrypting: true }, { as: "readable" });
    expect(out.data).toEqual(tx.body);
  });

  test("refuses readable bodies when pinned to encryption", async () => {
    const pinned: Ctx = { userId, mode: "standard", vault, pinned: true };
    expect(() => writeState(pinned)).toThrow(Downgrade);
    await expect(encode(tx, pinned)).rejects.toThrow(Downgrade);
    await expect(encode(tx, { userId, mode: "encrypting", vault, pinned: true }, { as: "readable" })).rejects.toThrow(Downgrade);
    await expect(encode(tx, { userId, mode: "decrypting", vault, pinned: true }, { as: "readable" })).rejects.toThrow(Downgrade);
    await expect(encode(tx, { ...encrypted, decrypting: true }, { as: "readable" })).rejects.toThrow(SealError);
    expect((await encode(tx, { ...pinned, decrypting: true })).data).toEqual(tx.body);
  });

  test("rejects readable bodies when encrypted, or pinned and not decrypting", async () => {
    const readable = wire(await encode(tx, standard));
    const pic = wire(await encode(photo, standard));
    const bad: Ctx[] = [
      encrypted,
      { ...encrypted, pinned: false },
      { userId, mode: "standard", vault: null, pinned: true },
      { userId, mode: "decrypting", vault, pinned: true },
      { userId, mode: "encrypting", vault, pinned: true, full: true },
      { userId, mode: "encrypted", vault, pinned: true, decrypting: true },
    ];
    for (const ctx of bad) {
      expect(readableOk(ctx)).toBe(false);
      await expect(decode(readable, ctx)).rejects.toThrow(Unsealed);
      await expect(decode(pic, ctx)).rejects.toThrow(Unsealed);
      await expect(decode({ ...readable, body: "bogus" as never }, ctx)).rejects.toThrow(Unsealed);
      await expect(openBody("photo", "readable", new Uint8Array([1, 2]), metaOf(userId, photo), ctx)).rejects.toThrow(Unsealed);
      await expect(openBody("raw", "readable", { payload: 1 }, metaOf(userId, tx), ctx)).rejects.toThrow(Unsealed);
    }
    const good: Ctx[] = [
      standard,
      { userId, mode: "encrypting", vault },
      { userId, mode: "encrypting", vault, pinned: true },
      { userId, mode: "decrypting", vault },
      { userId, mode: "decrypting", vault, pinned: true, decrypting: true },
      { userId, mode: "standard", vault: null, pinned: true, decrypting: true },
    ];
    for (const ctx of good) {
      expect(readableOk(ctx)).toBe(true);
      expect((await decode(readable, ctx)).body).toEqual(tx.body);
      expect(await openBody("photo", "readable", new Uint8Array([1, 2]), metaOf(userId, photo), ctx)).toEqual(new Uint8Array([1, 2]));
    }
    const sealed = wire(await encode(tx, encrypted));
    for (const ctx of bad.filter((c) => c.mode !== "standard")) expect((await decode(sealed, ctx)).body).toEqual(tx.body);
  });

  test("refuses to seal without keys or when encryption is off", async () => {
    await expect(encode(tx, { userId, mode: "encrypted", vault: null })).rejects.toThrow(Locked);
    await expect(decode(wire(await encode(tx, encrypted)), { ...encrypted, vault: null })).rejects.toThrow(Locked);
    await expect(encode(tx, standard, { as: "sealed" })).rejects.toThrow(SealError);
  });

  test("heavy kinds listed without bodies decode to null", async () => {
    const w = wire(await encode(photo, encrypted));
    delete w.sealed;
    const back = await decode(w, encrypted);
    expect(back.body).toBeNull();
    await expect(encode(back, encrypted)).rejects.toThrow();
  });
});

describe("upgrade chain", () => {
  test("starts empty at v1", () => {
    expect(version("transaction")).toBe(1);
    expect(upgrade("transaction", 1, { a: 1 })).toEqual({ a: 1 });
  });

  test("runs steps on read and writes the new version", async () => {
    STEPS.group = [(b) => ({ ...b, renamed: b.name })];
    try {
      expect(version("group")).toBe(2);
      const g = put("group", { name: "Food", kind: "expense", sort: 1 });
      expect(g.v).toBe(2);
      const old: WireDoc = { ...wire(await encode({ ...g, v: 1 }, standard)), v: 1 };
      const back = await decode(old, standard);
      expect(back.v).toBe(2);
      expect((back.body as { renamed?: string }).renamed).toBe("Food");
      expect((await encode(back, standard)).v).toBe(2);
    } finally {
      delete STEPS.group;
    }
  });

  test("connections and accounts lose the removed Monobank sync fields", () => {
    expect(version("connection")).toBe(2);
    expect(version("account")).toBe(2);
    expect(upgrade("connection", 1, { provider: "monobank", label: "Mono", lastSyncedAt: null, token: "tok", secret: "v2.x" }))
      .toEqual({ provider: "monobank", label: "Mono", lastSyncedAt: null });
    expect(upgrade("account", 1, { title: "black", type: "CACC", currency: 980, externalId: "a", syncedUntil: "x", backfilledTo: null }))
      .toEqual({ title: "black", type: "CACC", currency: 980, externalId: "a" });
    expect(upgrade("connection", 2, { provider: "otp", label: "OTP", lastSyncedAt: null })).toEqual({ provider: "otp", label: "OTP", lastSyncedAt: null });
  });

  test("a body from a newer client asks to reload", async () => {
    const w = { ...wire(await encode(dash, standard)), v: 7 };
    await expect(decode(w, standard)).rejects.toThrow(ReloadRequired);
  });
});
