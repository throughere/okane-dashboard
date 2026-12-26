import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { BETTER_AUTH_SECRET } from "$app/env/private";
import { auth, avatar } from "#lib/server/auth.ts";
import { ApiError, bad, pgCode } from "#lib/server/api.ts";
import { limiter, TOO_MANY } from "#lib/server/limiter.ts";
import type { Conn, Db, Tx } from "#lib/database/db.ts";
import { account, session, user, vault } from "#lib/database/schema/index.ts";
import { KDF_DEFAULTS, assertKdfFloor, proofHash, randomSalt, b64u, type KdfParams } from "#lib/crypto/index.ts";

export type Mode = "standard" | "encrypting" | "encrypted" | "decrypting";
export type VaultRow = typeof vault.$inferSelect;

const B64U = /^[A-Za-z0-9_-]*$/;
const WRAPPED = 1 + 12 + 32 + 16;

const mac = (label: string, email: string) =>
  createHmac("sha256", BETTER_AUTH_SECRET).update(`${label}${email.trim().toLowerCase()}`).digest();

export const fakeSalt = (email: string) => mac("okane/fake-salt/", email).subarray(0, 16).toString("base64url");

export function fakeWrapped(email: string) {
  const a = mac("okane/fake-wrap/a/", email);
  const b = mac("okane/fake-wrap/b/", email);
  return Buffer.concat([Buffer.of(1), a, b]).subarray(0, WRAPPED).toString("base64url");
}

const ADDRESS = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function email(v: unknown): string {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!e || e.length > 320 || !ADDRESS.test(e)) throw bad("Enter a valid email");
  return e;
}

export function validEmail(v: unknown): string | null {
  try {
    return email(v);
  } catch {
    return null;
  }
}

export function name(v: unknown): string {
  const n = typeof v === "string" ? v.trim() : "";
  if (!n || n.length > 80) throw bad("Enter a name of up to 80 characters");
  return n;
}

export function authKey(v: unknown, label = "authKey"): string {
  if (typeof v !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(v)) throw bad(`Invalid ${label}`);
  return v;
}

export function b64Bytes(v: unknown, label: string, min: number, max: number): string {
  if (typeof v !== "string" || !B64U.test(v) || v.length % 4 === 1) throw bad(`Invalid ${label}`);
  const n = Buffer.from(v, "base64url").length;
  if (n < min || n > max) throw bad(`Invalid ${label}`);
  return v;
}

export const salt = (v: unknown) => b64Bytes(v, "salt", 16, 64);

export const newSalt = (v: unknown) => b64Bytes(v, "salt", 16, 16);

export function wrapped(v: unknown, label: string): string {
  b64Bytes(v, label, WRAPPED, WRAPPED);
  if (Buffer.from(v as string, "base64url")[0] !== 1) throw bad(`Invalid ${label}`);
  return v as string;
}

export function kdf(v: unknown): KdfParams {
  const k = v as KdfParams;
  if (!k || typeof k !== "object") throw bad("Invalid kdf");
  try {
    assertKdfFloor(k);
  } catch {
    throw bad("Invalid kdf");
  }
  return { m: k.m, t: k.t, p: k.p };
}

export function proofDigest(v: unknown, label = "recoveryProofHash"): string {
  if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) throw bad(`Invalid ${label}`);
  return v;
}

export async function matchesProof(proof: unknown, stored: string | null): Promise<boolean> {
  if (typeof proof !== "string" || !B64U.test(proof) || !stored) return false;
  let digest: string;
  try {
    digest = await proofHash(proof);
  } catch {
    return false;
  }
  const a = Buffer.from(digest, "hex");
  const b = Buffer.from(stored, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function checkVaultProof(v: VaultRow, proof: unknown) {
  if (typeof proof !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(proof)) throw bad("Invalid vaultProof");
  if (!(await matchesProof(proof, v.vault_proof_hash))) throw new ApiError(403, { error: "The vault key does not match." });
}

export async function findUser(conn: Conn, address: string) {
  const [u] = await conn.select({ id: user.id }).from(user).where(eq(user.email, address));
  return u ?? null;
}

export async function findVault(conn: Conn, userId: string): Promise<VaultRow | null> {
  const [row] = await conn.select().from(vault).where(eq(vault.user_id, userId));
  return row ?? null;
}

export async function lockVault(tx: Tx, userId: string): Promise<VaultRow> {
  const [row] = await tx.select().from(vault).where(eq(vault.user_id, userId)).for("update");
  if (!row) throw new ApiError(401, { error: SIGN_IN_AGAIN });
  return row;
}

export function wire(v: VaultRow) {
  return {
    mode: v.mode,
    salt: v.salt,
    kdf: v.kdf,
    epoch: v.epoch,
    wrappedPassword: v.wrapped_password,
    wrappedRecovery: v.wrapped_recovery,
    hasRecovery: !!v.recovery_proof_hash,
  };
}

const credential = (userId: string) => and(eq(account.userId, userId), eq(account.providerId, "credential"));

export async function storedHash(conn: Conn, userId: string): Promise<string | null> {
  const [row] = await conn.select({ password: account.password }).from(account).where(credential(userId));
  return row?.password ?? null;
}

export async function checkPassword(conn: Conn, userId: string, password: string): Promise<boolean> {
  const ctx = await auth.$context;
  const hash = await storedHash(conn, userId);
  if (!hash) {
    await ctx.password.hash(password);
    return false;
  }
  return ctx.password.verify({ hash, password });
}

export async function setPassword(tx: Tx, userId: string, key: string) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(key);
  const done = await tx
    .update(account)
    .set({ password: hash, updatedAt: new Date() })
    .where(credential(userId))
    .returning({ id: account.id });
  if (!done.length) throw new ApiError(400, { error: "This account has no password" });
}

export const SIGN_IN_AGAIN = "Sign in again to continue.";

export async function verifyAuth(conn: Conn, v: VaultRow, body: Record<string, unknown>, ip: string) {
  const lim = limiter("reauth", v.user_id, ip);
  if (lim.blocked()) throw new ApiError(429, { error: TOO_MANY });
  if (!(await checkPassword(conn, v.user_id, authKey(body.authKey)))) {
    lim.fail();
    throw new ApiError(403, { error: "Password is incorrect." });
  }
}

export async function revokeSessions(tx: Tx, userId: string, keep: string | null) {
  await tx
    .delete(session)
    .where(keep ? and(eq(session.userId, userId), sql`${session.id} <> ${keep}`) : eq(session.userId, userId));
}

export const TAKEN = "An account with this email already exists.";

export type NewAccount = { name: string; email: string; salt: string; kdf: KdfParams; authKey: string };

export async function createAccount(db: Db, a: NewAccount): Promise<string | null> {
  if (await findUser(db, a.email)) return null;
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(a.authKey);
  const id = ctx.generateId({ model: "user" }) || crypto.randomUUID();
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(user).values({
        id,
        name: a.name,
        email: a.email,
        emailVerified: false,
        image: avatar({ email: a.email }),
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(account).values({
        id: ctx.generateId({ model: "account" }) || crypto.randomUUID(),
        accountId: id,
        providerId: "credential",
        userId: id,
        password: hash,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(vault).values({ user_id: id, mode: "standard", salt: a.salt, kdf: a.kdf, updated_at: now });
    });
  } catch (e) {
    if (pgCode(e).code === "23505") return null;
    throw e;
  }
  return id;
}
