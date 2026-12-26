import { fail, redirect, isRedirect } from "@sveltejs/kit";
import { APIError } from "better-auth/api";
import { and, eq, gt } from "drizzle-orm";
import { auth, authHeaders } from "#lib/server/auth.ts";
import { limiter, TOO_MANY } from "#lib/server/limiter.ts";
import { db } from "#lib/database/db-server.ts";
import { session, user } from "#lib/database/schema/index.ts";
import { pgCode } from "#lib/server/api.ts";
import { text } from "#lib/server/form.ts";
import { TAKEN, checkPassword, validEmail } from "#lib/server/vault.ts";
import type { Actions, PageServerLoad } from "./$types";

const AUTH_KEY = /^[A-Za-z0-9_-]{43}$/;

const LOCAL = new Set(["127.0.0.1", "::1", "0000:0000:0000:0000:0000:0000:0000:0000"]);

function describeIp(ip: string | null | undefined): string | null {
  if (!ip || LOCAL.has(ip)) return null;
  if (!ip.includes(":")) return ip;
  const groups = ip.split(":").map((g) => g.replace(/^0+(?=.)/, ""));
  const network = groups.slice(0, 4).join(":");
  const rest = groups.slice(4);
  return rest.every((g) => g === "0") ? `${network}::/64` : groups.join(":");
}

const WRONG = "Wrong password";

function failed(e: unknown) {
  if (isRedirect(e)) throw e;
  if (e instanceof APIError && e.body?.code === "INVALID_PASSWORD") return fail(403, { error: WRONG });
  console.error(e);
  return fail(500, { error: "Something went wrong. Try again." });
}

export const load: PageServerLoad = async ({ locals }) => {
  const sessions = await db
    .select()
    .from(session)
    .where(and(eq(session.userId, locals.user!.id), gt(session.expiresAt, new Date())));

  const currentId = locals.session?.id ?? null;

  return {
    devices: sessions
      .map((s) => ({
        id: s.id,
        current: s.id === currentId,
        ipAddress: describeIp(s.ipAddress),
        userAgent: s.userAgent ?? null,
        createdAt: s.createdAt,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.getTime() - a.createdAt.getTime()),
  };
};

export const actions: Actions = {
  profile: async (event) => {
    const name = text(await event.request.formData(), "name").slice(0, 80);
    if (!name) return fail(400, { error: "Enter a name" });
    try {
      await auth.api.updateUser({ body: { name }, headers: authHeaders(event) });
    } catch (e) {
      return failed(e);
    }
  },

  email: async (event) => {
    const me = event.locals.user!;
    const form = await event.request.formData();
    const email = validEmail(text(form, "email"));
    const authKey = text(form, "authKey");

    if (!email) return fail(400, { error: "Enter a valid email" });
    if (email === me.email) return fail(400, { error: "This is already your email" });
    if (!AUTH_KEY.test(authKey)) return fail(400, { error: "Enter a password" });
    const lim = limiter("reauth", me.id, event.getClientAddress());
    if (lim.blocked()) return fail(429, { error: TOO_MANY });
    if (!(await checkPassword(db, me.id, authKey))) {
      lim.fail();
      return fail(403, { error: WRONG });
    }

    try {
      await db.update(user).set({ email, emailVerified: false }).where(eq(user.id, me.id));
    } catch (e) {
      if (pgCode(e).code === "23505") return fail(409, { error: TAKEN });
      return failed(e);
    }
  },

  signOutDevice: async (event) => {
    const id = text(await event.request.formData(), "id");
    if (!id || id === event.locals.session?.id) return fail(400, { error: "Choose another device" });
    await db.delete(session).where(and(eq(session.id, id), eq(session.userId, event.locals.user!.id)));
  },

  signOutOthers: async (event) => {
    try {
      await auth.api.revokeOtherSessions({ headers: authHeaders(event) });
    } catch (e) {
      return failed(e);
    }
  },

  deleteAccount: async (event) => {
    const me = event.locals.user!;
    const authKey = text(await event.request.formData(), "authKey");

    if (!AUTH_KEY.test(authKey)) return fail(400, { error: "Enter a password" });
    const lim = limiter("reauth", me.id, event.getClientAddress());
    if (lim.blocked()) return fail(429, { error: TOO_MANY });
    if (!(await checkPassword(db, me.id, authKey))) {
      lim.fail();
      return fail(403, { error: WRONG });
    }

    try {
      await auth.api.deleteUser({ body: { password: authKey }, headers: authHeaders(event) });
    } catch (e) {
      return failed(e);
    }
    redirect(303, "/login");
  },
};
