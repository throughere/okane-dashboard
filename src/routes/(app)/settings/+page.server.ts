import { fail, redirect, isRedirect } from "@sveltejs/kit";
import { APIError } from "better-auth/api";
import { and, eq, gt } from "drizzle-orm";
import { auth, authHeaders } from "#lib/server/auth.ts";
import { limiter, TOO_MANY } from "#lib/server/limiter.ts";
import { db } from "#lib/database/db-server.ts";
import { session } from "#lib/database/schema/index.ts";
import { text } from "#lib/server/form.ts";
import { checkPassword, validEmail } from "#lib/server/vault.ts";
import type { Actions, PageServerLoad } from "./$types";

const AUTH_KEY = /^[A-Za-z0-9_-]{43}$/;

const LOCAL = new Set(["127.0.0.1", "::1", "0000:0000:0000:0000:0000:0000:0000:0000"]);

function describeIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  if (LOCAL.has(ip)) return "This computer";
  if (!ip.includes(":")) return ip;
  const groups = ip.split(":").map((g) => g.replace(/^0+(?=.)/, ""));
  const network = groups.slice(0, 4).join(":");
  const rest = groups.slice(4);
  return rest.every((g) => g === "0") ? `${network}::/64` : groups.join(":");
}

function authFail(section: string, error: unknown, fallback: string) {
  if (isRedirect(error)) throw error;
  if (error instanceof APIError) {
    if (error.body?.code === "INVALID_PASSWORD") {
      return fail(400, { section, error: section === "password" ? "Current password is incorrect." : "Password is incorrect." });
    }
    return fail(error.statusCode ?? 400, { section, error: error.body?.message ?? fallback });
  }
  console.error(error);
  return fail(500, { section, error: fallback });
}

export const load: PageServerLoad = async (event) => {
  const { locals } = event;
  const [sessions, accounts] = await Promise.all([
    db
      .select()
      .from(session)
      .where(and(eq(session.userId, locals.user!.id), gt(session.expiresAt, new Date()))),
    auth.api.listUserAccounts({ headers: authHeaders(event) }),
  ]);

  const currentId = locals.session?.id ?? null;

  return {
    providers: accounts.map((a) => a.providerId),
    sessions: sessions
      .map((s) => ({
        id: s.id,
        current: s.id === currentId,
        ipAddress: describeIp(s.ipAddress),
        userAgent: s.userAgent ?? null,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current)),
    sessionCount: sessions.length,
  };
};

export const actions: Actions = {
  profile: async (event) => {
    const { locals } = event;
    const name = text(await event.request.formData(), "name");
    if (!name) return fail(400, { section: "profile", error: "Name cannot be empty." });
    if (name === locals.user!.name) return { section: "profile", success: "No changes." };

    try {
      await auth.api.updateUser({ body: { name }, headers: authHeaders(event) });
    } catch (error) {
      return authFail("profile", error, "Could not update your profile.");
    }
    return { section: "profile", success: "Name updated." };
  },

  email: async (event) => {
    const { locals } = event;
    const form = await event.request.formData();
    const newEmail = validEmail(text(form, "email"));
    const authKey = text(form, "authKey");

    if (!newEmail) {
      return fail(400, { section: "email", error: "Enter a valid email address." });
    }
    if (newEmail === locals.user!.email) {
      return fail(400, { section: "email", error: "That is already your email." });
    }
    if (!AUTH_KEY.test(authKey)) {
      return fail(400, { section: "email", error: "Enter your password to confirm." });
    }
    const lim = limiter("reauth", locals.user!.id, event.getClientAddress());
    if (lim.blocked()) return fail(429, { section: "email", error: TOO_MANY });
    if (!(await checkPassword(db, locals.user!.id, authKey))) {
      lim.fail();
      return fail(403, { section: "email", error: "Password is incorrect." });
    }

    try {
      await auth.api.changeEmail({ body: { newEmail }, headers: authHeaders(event) });
    } catch (error) {
      return authFail("email", error, "Could not change your email.");
    }

    const after = await auth.api.getSession({ headers: authHeaders(event) });
    if (after?.user.email !== newEmail) {
      return fail(409, {
        section: "email",
        error: "That email could not be used. It may already be registered.",
      });
    }
    return { section: "email", success: "Email updated." };
  },

  revokeSession: async (event) => {
    const id = text(await event.request.formData(), "id");
    if (!id || id === event.locals.session?.id) return fail(400, { section: "sessions", error: "Choose another device to sign out." });
    await db.delete(session).where(and(eq(session.id, id), eq(session.userId, event.locals.user!.id)));
    return { section: "sessions", success: "Signed that device out." };
  },

  revokeOthers: async (event) => {
    try {
      await auth.api.revokeOtherSessions({ headers: authHeaders(event) });
    } catch (error) {
      return authFail("sessions", error, "Could not sign out other devices.");
    }
    return { section: "sessions", success: "Signed out everywhere else." };
  },

  deleteAccount: async (event) => {
    const form = await event.request.formData();
    const authKey = text(form, "authKey");

    if (text(form, "confirm") !== "DELETE") {
      return fail(400, { section: "danger", error: "Type DELETE to confirm." });
    }
    if (!AUTH_KEY.test(authKey)) {
      return fail(400, { section: "danger", error: "Enter your password to confirm." });
    }
    const lim = limiter("reauth", event.locals.user!.id, event.getClientAddress());
    if (lim.blocked()) return fail(429, { section: "danger", error: TOO_MANY });
    if (!(await checkPassword(db, event.locals.user!.id, authKey))) {
      lim.fail();
      return fail(403, { section: "danger", error: "Password is incorrect." });
    }

    try {
      await auth.api.deleteUser({ body: { password: authKey }, headers: authHeaders(event) });
    } catch (error) {
      return authFail("danger", error, "Could not delete your account.");
    }
    redirect(303, "/login");
  },
};
