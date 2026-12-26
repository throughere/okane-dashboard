import { describe, expect, test } from "bun:test";
import {
  KDF_DEFAULTS,
  handoffKeys,
  openHandoff,
  sealHandoff,
  validHandoffKey,
  b64u,
  deriveLogin,
  deriveMaster,
  extId,
  formatRecoveryKey,
  fromB64u,
  hex,
  newRecoveryKey,
  newVaultSecret,
  openBytes,
  openJson,
  openVault,
  parseRecoveryKey,
  proofHash,
  randomSalt,
  recoveryKeys,
  sealBytes,
  sealJson,
  unwrapSecret,
  utf8,
  vaultProof,
  wrapSecret,
  assertKdfFloor,
  docAad,
  type DocMeta,
} from "./index";

const fast = { m: 1024, t: 1, p: 1 };
const meta: DocMeta = {
  userId: "u_42",
  id: "7f1c2a9e-0d4b-4c55-9a51-3b0f5d7e2c11",
  kind: "transaction",
  v: 1,
  parentId: "3d6f0b1e-8a2c-4e7f-b9d4-1c5a7e2f9b30",
  refId: null,
};

async function login(password: string, salt = randomSalt()) {
  return deriveLogin(await deriveMaster(password, salt, fast));
}

describe("encoding", () => {
  test("base64url round trip", () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33, 100000]) {
      const b = crypto.getRandomValues(new Uint8Array(Math.min(n, 65536)));
      const s = b64u(b);
      expect(s).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(fromB64u(s)).toEqual(b);
    }
    expect(b64u(Uint8Array.of(0xfb, 0xff))).toBe("-_8");
    expect(() => fromB64u("ab+c")).toThrow();
  });
});

describe("kdf", () => {
  test("deterministic", async () => {
    const salt = randomSalt();
    const a = await deriveMaster("hunter2", salt, fast);
    const b = await deriveMaster("hunter2", salt, fast);
    expect(a.length).toBe(32);
    expect(a).toEqual(b);
    expect((await deriveLogin(a)).authKey).toBe((await deriveLogin(b)).authKey);
  });

  test("salt and password matter", async () => {
    const salt = randomSalt();
    const base = hex(await deriveMaster("hunter2", salt, fast));
    expect(hex(await deriveMaster("hunter3", salt, fast))).not.toBe(base);
    expect(hex(await deriveMaster("hunter2", randomSalt(), fast))).not.toBe(
      base,
    );
    expect(
      hex(await deriveMaster("hunter2", salt, { ...fast, t: 2 })),
    ).not.toBe(base);
  });

  test("password is NFC normalized", async () => {
    const salt = randomSalt();
    const composed = await deriveMaster("café", salt, fast);
    const decomposed = await deriveMaster("café", salt, fast);
    expect(composed).toEqual(decomposed);
  });

  test("authKey and passwordKek are independent", async () => {
    const { authKey, passwordKek } = await login("pw");
    expect(fromB64u(authKey).length).toBe(32);
    expect(passwordKek.extractable).toBe(false);
    expect(passwordKek.algorithm).toMatchObject({
      name: "AES-GCM",
      length: 256,
    });
  });

  test("kdf floor", () => {
    expect(() => assertKdfFloor(KDF_DEFAULTS)).not.toThrow();
    expect(() => assertKdfFloor({ m: 1048576, t: 10, p: 4 })).not.toThrow();
    for (const bad of [
      { m: 65535, t: 3, p: 1 },
      { m: 65536, t: 2, p: 1 },
      { m: 65536, t: 3, p: 0 },
      { m: 1048577, t: 3, p: 1 },
      { m: 65536, t: 11, p: 1 },
      { m: 65536, t: 3, p: 5 },
      { m: 65536.5, t: 3, p: 1 },
      { m: Infinity, t: 3, p: 1 },
      { m: NaN, t: 3, p: 1 },
      { m: "65536", t: 3, p: 1 },
      { m: 65536, t: 3 },
      null,
    ]) {
      expect(() => assertKdfFloor(bad as never)).toThrow(/kdf: params/);
    }
  });

  test("rejects bad params", async () => {
    await expect(
      deriveMaster("pw", randomSalt(), { m: 1024, t: 0, p: 1 }),
    ).rejects.toThrow();
    await expect(deriveMaster("pw", new Uint8Array(8), fast)).rejects.toThrow();
  });

  test("real defaults", async () => {
    const salt = randomSalt();
    const started = performance.now();
    const master = await deriveMaster(
      "correct horse battery staple",
      salt,
      KDF_DEFAULTS,
    );
    const ms = performance.now() - started;
    console.log(
      `argon2id m=${KDF_DEFAULTS.m} t=${KDF_DEFAULTS.t} p=${KDF_DEFAULTS.p}: ${ms.toFixed(0)} ms`,
    );
    expect(master.length).toBe(32);
  }, 30000);
});

describe("vault", () => {
  test("wrap and unwrap", async () => {
    const { passwordKek } = await login("pw");
    const secret = newVaultSecret();
    const wrapped = await wrapSecret(secret, passwordKek);
    expect(fromB64u(wrapped)[0]).toBe(1);
    expect(fromB64u(wrapped).length).toBe(1 + 12 + 32 + 16);
    expect(await unwrapSecret(wrapped, passwordKek)).toEqual(secret);
    expect(await wrapSecret(secret, passwordKek)).not.toBe(wrapped);
  });

  test("wrong kek fails", async () => {
    const salt = randomSalt();
    const right = await login("pw", salt);
    const wrong = await login("pw!", salt);
    const wrapped = await wrapSecret(newVaultSecret(), right.passwordKek);
    await expect(unwrapSecret(wrapped, wrong.passwordKek)).rejects.toThrow(
      /vault: cannot decrypt/,
    );
  });

  test("password change re-wraps the same secret", async () => {
    const old = await login("old");
    const next = await login("new");
    const secret = newVaultSecret();
    const opened = await unwrapSecret(
      await wrapSecret(secret, old.passwordKek),
      old.passwordKek,
    );
    const rewrapped = await wrapSecret(opened, next.passwordKek);
    expect(await unwrapSecret(rewrapped, next.passwordKek)).toEqual(secret);
  });

  test("keys are non-extractable", async () => {
    const { dataKey, extKey } = await openVault(newVaultSecret());
    const { passwordKek } = await login("pw");
    const { recoveryKek } = await recoveryKeys(
      parseRecoveryKey(newRecoveryKey()),
    );
    for (const key of [dataKey, extKey, passwordKek, recoveryKek]) {
      expect(key.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
    }
    expect(dataKey.usages.sort()).toEqual(["decrypt", "encrypt"]);
    expect(extKey.usages).toEqual(["sign"]);
  });

  test("same secret gives same keys", async () => {
    const secret = newVaultSecret();
    const a = await openVault(secret);
    const b = await openVault(new Uint8Array(secret));
    const sealed = await sealJson(a.dataKey, meta, { x: 1 });
    expect(await openJson(b.dataKey, meta, sealed)).toEqual({ x: 1 });
    expect(await extId(a.extKey, "abc")).toBe(await extId(b.extKey, "abc"));
  });
});

describe("vault proof", () => {
  test("proof is 32 bytes and the hash is its SHA-256", async () => {
    const { proof, hash } = await vaultProof(newVaultSecret());
    const raw = fromB64u(proof);
    expect(raw.length).toBe(32);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hex(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)))).toBe(hash);
    expect(await proofHash(proof)).toBe(hash);
  });

  test("deterministic per secret, distinct across secrets and from other derivations", async () => {
    const secret = newVaultSecret();
    const a = await vaultProof(secret);
    expect(await vaultProof(new Uint8Array(secret))).toEqual(a);
    expect((await vaultProof(newVaultSecret())).proof).not.toBe(a.proof);
    expect(secret.some((b) => b !== 0)).toBe(true);
    const fixed = new Uint8Array(32).fill(9);
    const p = await vaultProof(fixed);
    expect(p.proof).not.toBe((await recoveryKeys(new Uint8Array(25).fill(9))).recoveryProof);
    expect(p.proof).not.toBe(b64u(fixed));
  });

  test("rejects secrets of the wrong length", async () => {
    await expect(vaultProof(new Uint8Array(31))).rejects.toThrow("vault: secret must be 32 bytes");
    await expect(vaultProof(new Uint8Array(33))).rejects.toThrow("vault: secret must be 32 bytes");
  });
});

describe("recovery", () => {
  test("format", () => {
    const text = newRecoveryKey();
    expect(text).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){7}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(text).not.toMatch(/[ILOU]/);
  });

  test("round trip, case and spacing", () => {
    const bytes = crypto.getRandomValues(new Uint8Array(25));
    const text = formatRecoveryKey(bytes);
    expect(parseRecoveryKey(text)).toEqual(bytes);
    expect(parseRecoveryKey(text.toLowerCase())).toEqual(bytes);
    expect(parseRecoveryKey(text.replace(/-/g, " "))).toEqual(bytes);
    expect(
      parseRecoveryKey(` ${text.replace(/-/g, "").toLowerCase()}\n`),
    ).toEqual(bytes);
    expect(parseRecoveryKey(text.replace(/-/g, " - "))).toEqual(bytes);
  });

  test("known vectors", () => {
    expect(formatRecoveryKey(new Uint8Array(25))).toBe(
      "00000-00000-00000-00000-00000-00000-00000-00000",
    );
    expect(formatRecoveryKey(new Uint8Array(25).fill(255))).toBe(
      "ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ",
    );
    expect(
      parseRecoveryKey("OOOOO-IIIII-LLLLL-00000-00000-00000-00000-00000"),
    ).toEqual(
      parseRecoveryKey("00000-11111-11111-00000-00000-00000-00000-00000"),
    );
  });

  test("rejects bad input", () => {
    const text = newRecoveryKey();
    expect(() => parseRecoveryKey(text.slice(0, -1))).toThrow(/40 characters/);
    expect(() => parseRecoveryKey(text + "0")).toThrow(/40 characters/);
    expect(() => parseRecoveryKey("U" + text.slice(1))).toThrow(
      /invalid character/,
    );
    expect(() => parseRecoveryKey("*" + text.slice(1))).toThrow(
      /invalid character/,
    );
    expect(() => parseRecoveryKey("")).toThrow();
  });

  test("keys and proof", async () => {
    const bytes = parseRecoveryKey(newRecoveryKey());
    const a = await recoveryKeys(bytes);
    const b = await recoveryKeys(new Uint8Array(bytes));
    expect(a.recoveryProof).toBe(b.recoveryProof);
    expect(fromB64u(a.recoveryProof).length).toBe(32);
    const hash = await proofHash(a.recoveryProof);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await proofHash(b.recoveryProof));
    const other = await recoveryKeys(parseRecoveryKey(newRecoveryKey()));
    expect(await proofHash(other.recoveryProof)).not.toBe(hash);
  });

  test("forgotten password flow", async () => {
    const secret = newVaultSecret();
    const text = newRecoveryKey();
    const { recoveryKek } = await recoveryKeys(parseRecoveryKey(text));
    const wrapped = await wrapSecret(secret, recoveryKek);
    const again = await recoveryKeys(
      parseRecoveryKey(text.toLowerCase().replace(/-/g, " ")),
    );
    expect(await unwrapSecret(wrapped, again.recoveryKek)).toEqual(secret);
    const wrong = await recoveryKeys(parseRecoveryKey(newRecoveryKey()));
    await expect(unwrapSecret(wrapped, wrong.recoveryKek)).rejects.toThrow();
  });
});

describe("seal", async () => {
  const { dataKey, extKey } = await openVault(newVaultSecret());

  test("json round trip", async () => {
    const value = {
      amount: -12345,
      payee: "Сільпо 🛒",
      edit: null,
      tags: [1, "a"],
      nested: { ok: true },
    };
    const sealed = await sealJson(dataKey, meta, value);
    expect(sealed[0]).toBe(1);
    expect(await openJson(dataKey, meta, sealed)).toEqual(value);
    expect(
      await openJson(dataKey, meta, await sealJson(dataKey, meta, "x")),
    ).toBe("x");
    expect(
      await openJson(dataKey, meta, await sealJson(dataKey, meta, null)),
    ).toBe(null);
  });

  test("bytes round trip", async () => {
    for (const n of [0, 1, 4091, 4092, 4093, 10000]) {
      const data = crypto.getRandomValues(new Uint8Array(n));
      const sealed = await sealBytes(dataKey, { ...meta, kind: "photo" }, data);
      expect(
        await openBytes(dataKey, { ...meta, kind: "photo" }, sealed),
      ).toEqual(data);
    }
  });

  test("fresh nonce every time", async () => {
    const a = await sealJson(dataKey, meta, { a: 1 });
    const b = await sealJson(dataKey, meta, { a: 1 });
    expect(hex(a)).not.toBe(hex(b));
  });

  test("aad binds id, kind and v", async () => {
    const sealed = await sealJson(dataKey, meta, { a: 1 });
    for (const m of [
      { ...meta, id: "00000000-0000-0000-0000-000000000000" },
      { ...meta, kind: "account" },
      { ...meta, v: 2 },
      { ...meta, userId: "u_43" },
      { ...meta, parentId: "00000000-0000-0000-0000-000000000000" },
      { ...meta, parentId: null },
      { ...meta, refId: "00000000-0000-0000-0000-000000000000" },
    ]) {
      await expect(openJson(dataKey, m, sealed)).rejects.toThrow(
        /seal: cannot decrypt/,
      );
    }
    const bin = await sealBytes(dataKey, meta, utf8("photo"));
    await expect(openBytes(dataKey, { ...meta, v: 2 }, bin)).rejects.toThrow(
      /seal: cannot decrypt/,
    );
  });

  test("rejects ambiguous meta", async () => {
    await expect(sealJson(dataKey, { ...meta, id: "a/b" }, 1)).rejects.toThrow(
      /invalid id/,
    );
    for (const bad of [
      { ...meta, userId: "u/1" },
      { ...meta, kind: "a/b" },
      { ...meta, parentId: "p/1" },
      { ...meta, refId: "r/1" },
      { ...meta, parentId: "-" },
      { ...meta, userId: "" },
    ]) {
      await expect(sealJson(dataKey, bad, 1)).rejects.toThrow(/seal: invalid/);
      await expect(openJson(dataKey, bad, new Uint8Array(64))).rejects.toThrow(
        /seal: invalid/,
      );
    }
    await expect(sealJson(dataKey, { ...meta, v: 1.5 }, 1)).rejects.toThrow(
      /invalid v/,
    );
    await expect(sealJson(dataKey, meta, undefined)).rejects.toThrow(
      /not JSON/,
    );
  });

  test("wrong key fails", async () => {
    const other = await openVault(newVaultSecret());
    const sealed = await sealJson(dataKey, meta, { a: 1 });
    await expect(openJson(other.dataKey, meta, sealed)).rejects.toThrow(
      /seal: cannot decrypt/,
    );
  });

  test("tamper detection", async () => {
    const sealed = await sealJson(dataKey, meta, { amount: 100 });
    for (const at of [1, 12, 13, 20, sealed.length - 1]) {
      const bad = new Uint8Array(sealed);
      bad[at] ^= 1;
      await expect(openJson(dataKey, meta, bad)).rejects.toThrow(
        /seal: cannot decrypt/,
      );
    }
    const ver = new Uint8Array(sealed);
    ver[0] = 2;
    await expect(openJson(dataKey, meta, ver)).rejects.toThrow(
      /unknown version 2/,
    );
    await expect(openJson(dataKey, meta, sealed.slice(0, 20))).rejects.toThrow(
      /too short/,
    );
    const photo = await sealBytes(dataKey, meta, utf8("abc"));
    photo[100] ^= 1;
    await expect(openBytes(dataKey, meta, photo)).rejects.toThrow(
      /seal: cannot decrypt/,
    );
  });

  test("json padding", async () => {
    const overhead = 1 + 12 + 16;
    const lengths = new Set<number>();
    for (const value of [
      1,
      "a",
      { amount: 5 },
      { amount: -99999999, description: "Coffee" },
    ]) {
      const sealed = await sealJson(dataKey, meta, value);
      expect((sealed.length - overhead) % 64).toBe(0);
      lengths.add(sealed.length);
    }
    expect([...lengths]).toEqual([overhead + 64]);
    const long = await sealJson(dataKey, meta, "x".repeat(62));
    expect(long.length - overhead).toBe(64);
    const longer = await sealJson(dataKey, meta, "x".repeat(63));
    expect(longer.length - overhead).toBe(128);
  });

  test("bytes padding", async () => {
    const overhead = 1 + 12 + 16;
    const sizes = [0, 1, 100, 4092].map(
      async (n) => (await sealBytes(dataKey, meta, new Uint8Array(n))).length,
    );
    expect(new Set(await Promise.all(sizes))).toEqual(
      new Set([overhead + 4096]),
    );
    expect((await sealBytes(dataKey, meta, new Uint8Array(4093))).length).toBe(
      overhead + 8192,
    );
  });

  test("extId", async () => {
    const a = await extId(extKey, "tx-123");
    expect(a).toBe(await extId(extKey, "tx-123"));
    expect(fromB64u(a).length).toBe(32);
    expect(await extId(extKey, "tx-124")).not.toBe(a);
    const other = await openVault(newVaultSecret());
    expect(await extId(other.extKey, "tx-123")).not.toBe(a);
  });
});

describe("pinned vectors", () => {
  test("kdf, recovery proof and extId stay stable", async () => {
    const salt = new Uint8Array(16).map((_, i) => i);
    const master = await deriveMaster("pässword", salt, fast);
    expect(hex(master)).toBe(
      "e01a8f20778a91722c41abfe375f50bf209025113dff5ad2482116869d034d68",
    );
    expect((await deriveLogin(master)).authKey).toBe(
      "52zFmXPU6g8-A5S1dGkeqxZbt4tyFYcLQZ3X-zZPySY",
    );
    expect((await recoveryKeys(new Uint8Array(25).fill(7))).recoveryProof).toBe(
      "-OgFTfy7slAIkUwH4Oi90RsVJWdNptbtEScJOnnWAqE",
    );
    const { extKey } = await openVault(new Uint8Array(32).fill(9));
    expect((await vaultProof(new Uint8Array(32).fill(9))).proof).toBe("P-hBfGYDVAwqRvuw5BkhHKhEeQ8NhVqkctW60T3rjyc");
    expect(docAad(meta)).toBe(
      "okane/doc/u_42/7f1c2a9e-0d4b-4c55-9a51-3b0f5d7e2c11/transaction/1/3d6f0b1e-8a2c-4e7f-b9d4-1c5a7e2f9b30/-",
    );
    expect(
      docAad({
        userId: "u",
        id: "p1",
        kind: "placement",
        v: 3,
        parentId: "d1",
        refId: "w1",
      }),
    ).toBe("okane/doc/u/p1/placement/3/d1/w1");
    expect(await extId(extKey, "abc")).toBe(
      "VGsiuoh0KfrbjspBagYd0-wBEG_2AvVn9Fpn5qm2Hak",
    );
  });
});

describe("cli login handoff", () => {
  test("only the terminal's key opens the sealed secret, for that code", async () => {
    const terminal = await handoffKeys();
    const other = await handoffKeys();
    const secret = newVaultSecret();
    const { epk, sealed } = await sealHandoff(terminal.publicKey, secret, "BCDF-GHJK");
    expect(await openHandoff(terminal, epk, sealed, "BCDF-GHJK")).toEqual(secret);
    await expect(openHandoff(other, epk, sealed, "BCDF-GHJK")).rejects.toThrow();
    await expect(openHandoff(terminal, epk, sealed, "BCDF-GHJX")).rejects.toThrow();
    expect(validHandoffKey(terminal.publicKey)).toBe(true);
    expect(validHandoffKey("abc")).toBe(false);
  });
});
