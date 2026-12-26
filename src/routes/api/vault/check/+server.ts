import { db } from "#lib/database/db-server.ts";
import { ApiError, api, input, userId } from "#lib/server/api.ts";
import { SIGN_IN_AGAIN, findVault, verifyAuth } from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const v = await findVault(db, userId(event));
  if (!v) throw new ApiError(401, { error: SIGN_IN_AGAIN });
  await verifyAuth(db, v, await input(event), event.getClientAddress());
  return { ok: true };
});
