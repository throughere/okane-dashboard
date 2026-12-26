import { api, userId } from "#lib/server/api.ts";
import { auth, authHeaders } from "#lib/server/auth.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  userId(event);
  await auth.api.signOut({ headers: authHeaders(event) });
  return { ok: true };
});
