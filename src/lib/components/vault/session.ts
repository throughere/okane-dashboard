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
import { BadRequest, api } from "#lib/client/api.ts";
import { forgetFilters } from "#lib/client/filters-key.ts";
import { KeyError, keys, newAccount, norm, signedIn } from "#lib/client/keys.svelte.ts";
import { readVault } from "./switch.ts";

const WENT_WRONG = "Something went wrong. Try again.";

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

export const vaultInfo = () => readVault(api);

export class SignInError extends KeyError {}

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
  const userId = await act("/login", body, WENT_WRONG);
  signedIn(email);
  return userId;
}

export async function logIn(email: string, password: string) {
  const address = norm(email);
  const pre = await api.vault.prelogin(address).catch((e) => {
    throw e instanceof BadRequest ? new SignInError("Enter a valid email") : e;
  });
  const { authKey, passwordKek } = await derive(password, pre.salt, pre.kdf);
  const body = new FormData();
  body.set("email", address);
  body.set("authKey", authKey);
  const userId = await act("/login", body, WENT_WRONG);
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
  const userId = await act("/register", body, WENT_WRONG);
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
  forgetFilters();
  location.assign("/login");
}
