import { deserialize } from "$app/forms";
import {
  KDF_DEFAULTS,
  assertKdfFloor,
  b64u,
  deriveLogin,
  deriveMaster,
  fromB64u,
  openVault,
  randomSalt,
  unwrapSecret,
  wipe,
  type KdfParams,
  type Vault,
} from "#lib/crypto/index.ts";
import { api, type VaultInfo } from "#lib/client/api.ts";
import { keys, newAccount, norm, signedIn } from "#lib/client/keys.svelte.ts";


export async function derive(password: string, salt: string | Uint8Array, kdf: KdfParams) {
  assertKdfFloor(kdf);
  const master = await deriveMaster(password, typeof salt === "string" ? fromB64u(salt) : salt, kdf);
  try {
    return await deriveLogin(master);
  } finally {
    wipe(master);
  }
}

export async function openWith(wrapped: string, kek: CryptoKey): Promise<Vault> {
  const secret = await unwrapSecret(wrapped, kek);
  try {
    return await openVault(secret);
  } finally {
    wipe(secret);
  }
}

export async function vaultInfo(): Promise<VaultInfo> {
  const v = await api.vault.get();
  assertKdfFloor(v.kdf);
  return v;
}

export class SignInError extends Error {}

async function act(path: string, body: FormData, fallback: string): Promise<string> {
  const res = await fetch(path, {
    method: "POST",
    body,
    headers: { "x-sveltekit-action": "true", accept: "application/json" },
  });
  const result = deserialize(await res.text());
  if (result.type === "success" && typeof result.data?.userId === "string") return result.data.userId;
  if (result.type === "failure") {
    const error = typeof result.data?.error === "string" ? result.data.error : fallback;
    throw new SignInError(error);
  }
  throw new SignInError(fallback);
}

export async function signIn(email: string, authKey: string): Promise<string> {
  const body = new FormData();
  body.set("email", email);
  body.set("authKey", authKey);
  const userId = await act("/login", body, "Could not sign in. Try again.");
  signedIn(email);
  return userId;
}

export async function logIn(email: string, password: string, stage: (s: "signing") => void = () => {}) {
  const address = norm(email);
  const pre = await api.vault.prelogin(address);
  const { authKey, passwordKek } = await derive(password, pre.salt, pre.kdf);
  stage("signing");
  const body = new FormData();
  body.set("email", address);
  body.set("authKey", authKey);
  const userId = await act("/login", body, "Could not sign in. Try again.");
  signedIn(address);
  return { userId, email: address, passwordKek };
}

export async function register(name: string, email: string, password: string) {
  const salt = randomSalt();
  const { authKey, passwordKek } = await derive(password, salt, KDF_DEFAULTS);
  const body = new FormData();
  body.set("name", name);
  body.set("email", email);
  body.set("salt", b64u(salt));
  body.set("kdf", JSON.stringify(KDF_DEFAULTS));
  body.set("authKey", authKey);
  const userId = await act("/register", body, "Could not create the account. Try again.");
  newAccount(email);
  return { userId, passwordKek };
}

export async function unlockAfterSignIn(userId: string, email: string, passwordKek: CryptoKey, remember: boolean) {
  try {
    await keys.init(userId, email);
    const info = await api.vault.get();
    keys.observe(info.mode);
    if (info.mode === "standard" || !info.wrappedPassword) return;
    await keys.unlockWithKeys(await openWith(info.wrappedPassword, passwordKek), { remember, epoch: info.epoch });
  } catch {
    keys.lock();
  }
}

export async function signOut(e: SubmitEvent) {
  e.preventDefault();
  await fetch("/logout", { method: "POST", body: new FormData(), headers: { "x-sveltekit-action": "true" } }).catch(() => undefined);
  await keys.forget().catch(() => undefined);
  location.assign("/login");
}
