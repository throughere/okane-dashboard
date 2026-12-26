import { fail } from "@sveltejs/kit";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { auth, authHeaders } from "#lib/server/auth.ts";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { TOO_MANY, limiter } from "#lib/server/limiter.ts";
import { findUser, validEmail } from "#lib/server/vault.ts";
import type { Actions } from "./$types";

const WRONG = "Invalid email or password.";
const AUTH_KEY = /^[A-Za-z0-9_-]{43}$/;

export const actions: Actions = {
  default: async (event) => {
    const form = await event.request.formData();
    const typed = String(form.get("email") ?? "");
    const email = validEmail(typed);
    if (!email) return fail(400, { email: typed.trim().slice(0, 320), error: "Enter a valid email." });
    const authKey = String(form.get("authKey") ?? "");
    const lim = limiter("login", email, event.getClientAddress());

    if (lim.blocked()) return fail(429, { email, error: TOO_MANY });
    if (!AUTH_KEY.test(authKey))
      return fail(400, {
        email,
        error: "Sign-in needs JavaScript. Reload and try again.",
      });

    const u = await findUser(db, email);
    const [v] = u ? await db.select().from(vault).where(eq(vault.user_id, u.id)) : [];
    if (!u || !v) {
      lim.fail();
      return fail(401, { email, error: WRONG });
    }

    let userId: string;
    try {
      const r = await auth.api.signInEmail({
        body: { email, password: authKey },
        headers: authHeaders(event),
      });
      userId = r.user.id;
    } catch (error) {
      if (!(error instanceof APIError)) throw error;
      lim.fail();
      const status = error.statusCode ?? 401;
      return fail(status, {
        email,
        error: status === 401 ? WRONG : (error.body?.message ?? WRONG),
      });
    }

    lim.clear();
    return { userId };
  },
};
