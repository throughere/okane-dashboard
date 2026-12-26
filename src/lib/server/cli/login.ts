import { randomBytes, createHash } from "node:crypto";
import { validHandoffKey } from "#lib/crypto/index.ts";
import { auth } from "#lib/server/auth.ts";
import { ApiError, bad } from "#lib/server/api.ts";

export const LOGIN_TTL = 10 * 60 * 1000;
export const POLL_EVERY = 2;
export const CLI_SESSION_DAYS = 30;
const CAP = 2000;
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
export const CLI_AGENT = "okane-cli";

type Approved = { token: string; email: string; epk: string | null; sealed: string | null };
type Pending = {
  code: string;
  poll: string;
  publicKey: string;
  name: string;
  expires: number;
  approved?: Approved;
  denied?: boolean;
};

const byCode = new Map<string, Pending>();
const byPoll = new Map<string, Pending>();

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function sweep(now = Date.now()) {
  for (const p of byCode.values()) if (p.expires <= now) drop(p);
}

function drop(p: Pending) {
  byCode.delete(p.code);
  byPoll.delete(p.poll);
}

function newCode(): string {
  for (;;) {
    const raw = [...randomBytes(8)].map((b) => LETTERS[b % LETTERS.length]).join("");
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    if (!byCode.has(code)) return code;
  }
}

export const normalCode = (code: unknown) =>
  typeof code === "string" ? code.toUpperCase().replace(/[^A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2") : "";

export const cleanName = (name: unknown) =>
  (typeof name === "string" ? name : "").replace(/[^\p{L}\p{N} ._@()-]/gu, "").trim().slice(0, 60) || "a computer";

export function startLogin(publicKey: unknown, name: unknown) {
  sweep();
  if (!validHandoffKey(publicKey)) throw bad("Couldn’t sign in. Try again.");
  if (byCode.size >= CAP) throw new ApiError(503, { error: "Too many sign-ins in progress. Try again in a few minutes." });
  const token = randomBytes(32).toString("base64url");
  const p: Pending = { code: newCode(), poll: hash(token), publicKey, name: cleanName(name), expires: Date.now() + LOGIN_TTL };
  byCode.set(p.code, p);
  byPoll.set(p.poll, p);
  return { code: p.code, poll: token, expiresIn: LOGIN_TTL / 1000, interval: POLL_EVERY };
}

export function pollLogin(token: unknown) {
  sweep();
  const p = typeof token === "string" ? byPoll.get(hash(token)) : undefined;
  if (!p) return { status: "expired" as const };
  if (p.denied) {
    drop(p);
    return { status: "denied" as const };
  }
  if (!p.approved) return { status: "pending" as const };
  drop(p);
  return { status: "approved" as const, ...p.approved };
}

export function pendingLogin(code: unknown) {
  sweep();
  const p = byCode.get(normalCode(code));
  if (!p || p.approved || p.denied) return null;
  return { code: p.code, name: p.name, publicKey: p.publicKey, expires: p.expires };
}

export async function approveLogin(
  code: unknown,
  user: { id: string; email: string },
  sealed: { epk: unknown; sealed: unknown },
  client: { ip: string },
) {
  const p = byCode.get(normalCode(code));
  if (!p || p.expires <= Date.now() || p.approved || p.denied) throw new ApiError(410, { error: "This code has expired. Run the command again." });
  const hasKey = sealed.epk != null || sealed.sealed != null;
  if (hasKey && (!validHandoffKey(sealed.epk) || typeof sealed.sealed !== "string" || sealed.sealed.length > 200))
    throw bad("Couldn’t sign in. Try again.");
  const ctx = await auth.$context;
  const session = await ctx.internalAdapter.createSession(
    user.id,
    false,
    {
      userAgent: `${CLI_AGENT} (${p.name})`,
      ipAddress: client.ip,
      expiresAt: new Date(Date.now() + CLI_SESSION_DAYS * 86400_000),
    },
    true,
  );
  if (!session) throw new Error("Couldn’t sign in. Try again.");
  p.approved = {
    token: session.token,
    email: user.email,
    epk: hasKey ? (sealed.epk as string) : null,
    sealed: hasKey ? (sealed.sealed as string) : null,
  };
}

export function denyLogin(code: unknown) {
  const p = byCode.get(normalCode(code));
  if (p && !p.approved) p.denied = true;
}
