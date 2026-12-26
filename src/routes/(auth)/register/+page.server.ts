import { fail } from "@sveltejs/kit";
import { APIError } from "better-auth/api";
import { auth, authHeaders } from "#lib/server/auth.ts";
import { db } from "#lib/database/db-server.ts";
import { ApiError } from "#lib/server/api.ts";
import { TOO_MANY_SIGNUPS, signupLimiter } from "#lib/server/limiter.ts";
import { TAKEN, authKey, createAccount, kdf, name, newSalt, validEmail, type NewAccount } from "#lib/server/vault.ts";
import type { Actions } from "./$types";

function parse(form: FormData, email: string): NewAccount {
  let params: unknown = null;
  try {
    params = JSON.parse(String(form.get("kdf") ?? ""));
  } catch {}
  return {
    name: name(form.get("name")),
    email,
    salt: newSalt(form.get("salt")),
    kdf: kdf(params),
    authKey: authKey(form.get("authKey")),
  };
}

export const actions: Actions = {
  default: async (event) => {
    const form = await event.request.formData();
    const typed = String(form.get("email") ?? "");
    const email = validEmail(typed);
    if (!email) return fail(400, { email: typed.trim().slice(0, 320), error: "Enter a valid email" });
    const lim = signupLimiter(email, event.getClientAddress());
    if (lim.blocked()) return fail(429, { email, error: TOO_MANY_SIGNUPS });
    lim.attempt();
    if (!form.get("authKey")) return fail(400, { email, error: "Something went wrong. Reload the page." });

    let input: NewAccount;
    try {
      input = parse(form, email);
    } catch (e) {
      if (e instanceof ApiError) return fail(400, { email, error: /^Enter/.test(e.message) ? e.message : "Something went wrong. Try again." });
      throw e;
    }

    const id = await createAccount(db, input);
    if (!id) return fail(409, { email, error: TAKEN });
    lim.created();

    try {
      const r = await auth.api.signInEmail({
        body: { email: input.email, password: input.authKey },
        headers: authHeaders(event),
      });
      return { userId: r.user.id };
    } catch (error) {
      if (!(error instanceof APIError)) throw error;
      return fail(error.statusCode ?? 500, { email, error: "Your account is ready. Sign in." });
    }
  },
};
