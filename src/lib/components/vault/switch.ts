import {
  assertKdfFloor,
  parseRecoveryKey,
  proofHash,
  recoveryKeys,
  unwrapSecret,
  vaultProof,
  wipe,
  wrapSecret,
} from "#lib/crypto/index.ts";
import { ApiError, type Api, type Mode, type State, type VaultInfo } from "#lib/client/api.ts";
import { KeyError } from "#lib/client/keys.svelte.ts";

export type Login = { authKey: string; passwordKek: CryptoKey };

export const GOAL: Record<State, Mode> = { sealed: "encrypted", readable: "standard" };

export const serverIsAhead = (e: unknown) => e instanceof ApiError && e.status === 409 && typeof e.body.mode === "string";

export async function readVault(api: Api): Promise<VaultInfo> {
  const v = await api.vault.get();
  assertKdfFloor(v.kdf);
  return v;
}

export async function unwrap(v: VaultInfo, kek: CryptoKey) {
  if (!v.wrappedPassword) throw new KeyError("Encryption is off. Reload the page.");
  return unwrapSecret(v.wrappedPassword, kek).catch(() => {
    throw new KeyError("Wrong password");
  });
}

async function withRecovery<T>(recovery: string, fn: (rk: Awaited<ReturnType<typeof recoveryKeys>>) => Promise<T>) {
  const key = parseRecoveryKey(recovery);
  try {
    return await fn(await recoveryKeys(key));
  } finally {
    wipe(key);
  }
}

const wrapRecovery = (own: Uint8Array, recovery: string) =>
  withRecovery(recovery, async (rk) => ({
    wrappedRecovery: await wrapSecret(own, rk.recoveryKek),
    recoveryProofHash: await proofHash(rk.recoveryProof),
  }));

const opens = (v: VaultInfo, recovery: string) =>
  withRecovery(recovery, async (rk) => {
    if (!v.wrappedRecovery) return false;
    const secret = await unwrapSecret(v.wrappedRecovery, rk.recoveryKek).catch(() => null);
    if (secret) wipe(secret);
    return !!secret;
  });

export async function saveRecovery(api: Api, login: Login, secret: Uint8Array, recovery: string) {
  const own = secret.slice();
  try {
    return await api.vault.recoveryKey({
      authKey: login.authKey,
      ...(await wrapRecovery(own, recovery)),
      vaultProof: (await vaultProof(own)).proof,
    });
  } finally {
    wipe(own);
  }
}

export async function startSealing(api: Api, login: Login, fresh: Uint8Array, recovery: string): Promise<{ info: VaultInfo; secret: Uint8Array }> {
  const own = fresh.slice();
  try {
    const info = await api.vault.encrypt({
      authKey: login.authKey,
      wrappedPassword: await wrapSecret(own, login.passwordKek),
      ...(await wrapRecovery(own, recovery)),
      vaultProofHash: (await vaultProof(own)).hash,
    });
    return { info, secret: own };
  } catch (e) {
    wipe(own);
    if (!serverIsAhead(e)) throw e;
  }
  const info = await readVault(api);
  const secret = await unwrap(info, login.passwordKek);
  if (info.mode === "decrypting" || (await opens(info, recovery))) return { info, secret };
  return { info: await saveRecovery(api, login, secret, recovery), secret };
}

export async function startOpening(api: Api, login: Login, v: VaultInfo): Promise<VaultInfo> {
  if (v.mode === "standard") return v;
  const own = await unwrap(v, login.passwordKek);
  try {
    if (v.mode === "decrypting") return v;
    return await api.vault.decrypt({ authKey: login.authKey, vaultProof: (await vaultProof(own)).proof });
  } catch (e) {
    if (!serverIsAhead(e)) throw e;
    return readVault(api);
  } finally {
    wipe(own);
  }
}
