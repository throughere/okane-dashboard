import { afterAll, describe, expect, test } from "bun:test";
import { plugin } from "bun";
import { compileModule } from "svelte/compiler";
import type { Vault } from "#lib/crypto/index.ts";
import type { Api, Mode } from "./api.ts";

plugin({
  name: "svelte-runes",
  setup(b) {
    b.onLoad({ filter: /\.svelte\.ts$/ }, async (a) => {
      const ts = new Bun.Transpiler({ loader: "ts" }).transformSync(await Bun.file(a.path).text());
      return { contents: compileModule(ts, { filename: a.path, generate: "client" }).js.code, loader: "js" };
    });
  },
});

const { Keys, moveAccount, newAccount, signedIn } = await import("./keys.svelte.ts");

const api = {} as Api;
let n = 0;
const fresh = () => `k${++n}-${crypto.randomUUID().slice(0, 6)}@okane.test`;

async function open(email: string, mode: Mode, userId: string = crypto.randomUUID()) {
  signedIn(email);
  const k = new Keys(api);
  await k.init(userId, email, mode);
  return k;
}

describe("keys pin", () => {
  test("the pin follows the email, not the user id the server reports", async () => {
    const a = fresh();
    const k = await open(a, "encrypted");
    expect(k.pinned).toBe(true);
    expect(k.full).toBe(true);
    const other = await open(a, "standard", "some-other-id");
    expect(other.pinned).toBe(true);
    expect(other.seenOnly).toBe(false);
    expect(other.downgrade).toBe(true);
    expect(() => other.ctx()).not.toThrow();
    expect(other.ctx().pinned).toBe(true);
  });

  test("a browser that has seen encryption asks once per account reported standard", async () => {
    await open(fresh(), "encrypted");
    const b = fresh();
    const k = await open(b, "standard");
    expect(k.pinned).toBe(true);
    expect(k.seenOnly).toBe(true);
    expect(k.downgrade).toBe(true);
    k.acceptStandard();
    expect(k.downgrade).toBe(false);
    expect((await open(b, "standard")).downgrade).toBe(false);
    const c = fresh();
    expect((await open(c, "standard")).downgrade).toBe(true);
  });

  test("an account created in this browser is accepted as standard", async () => {
    const d = fresh();
    newAccount(d);
    expect((await open(d, "standard")).downgrade).toBe(false);
  });

  test("decrypting needs this browser's approval, given only while the server reports decrypting", async () => {
    const e = fresh();
    const k = await open(e, "encrypted");
    expect(() => k.approveDecrypt()).toThrow();
    k.observe("decrypting");
    expect(k.decrypting).toBe(false);
    expect(k.ctx().pinned).toBe(true);
    k.approveDecrypt();
    expect(k.decrypting).toBe(true);
    k.observe("standard");
    expect(k.pinned).toBe(false);
    expect(k.downgrade).toBe(false);
    expect((await open(e, "standard")).downgrade).toBe(false);
    k.observe("encrypting");
    expect(k.pinned).toBe(true);
    expect(k.decrypting).toBe(false);
    expect((await open(e, "standard")).downgrade).toBe(true);
  });

  test("an approval is dropped when the server goes back to encrypted", async () => {
    const f = fresh();
    const k = await open(f, "encrypting");
    expect(k.full).toBe(false);
    k.observe("decrypting");
    k.approveDecrypt();
    k.observe("encrypted");
    expect(k.decrypting).toBe(false);
    expect(k.full).toBe(true);
    k.observe("standard");
    expect(k.downgrade).toBe(true);
    expect(() => k.acceptStandard()).not.toThrow();
    expect(k.downgrade).toBe(false);
  });

  test("accepting that encryption is off closes the vault, so saving works without a reload", async () => {
    const i = fresh();
    const k = await open(i, "encrypted");
    await k.unlockWithKeys({} as Vault);
    k.observe("standard");
    expect(k.downgrade).toBe(true);
    expect(k.vault).not.toBeNull();
    k.acceptStandard();
    expect(k.vault).toBeNull();
    expect(k.downgrade).toBe(false);
  });

  test("another tab of this browser turning encryption off closes the vault here", async () => {
    const j = fresh();
    const k = await open(j, "encrypted");
    await k.unlockWithKeys({} as Vault);
    const other = await open(j, "encrypted");
    other.observe("decrypting");
    other.approveDecrypt();
    other.observe("standard");
    k.observe("standard");
    expect(k.vault).toBeNull();
    expect(k.downgrade).toBe(false);
  });

  test("an email change moves the pin", async () => {
    const g = fresh();
    const h = fresh();
    signedIn(g);
    await open(g, "encrypted");
    moveAccount(g, h.toUpperCase());
    expect((await open(h, "standard")).seenOnly).toBe(false);
    expect((await open(h, "standard")).downgrade).toBe(true);
  });
});

afterAll(() => globalThis.localStorage?.clear());
