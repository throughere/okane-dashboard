import { eq } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, userId } from "#lib/server/api.ts";
import { SIGN_IN_AGAIN, wire } from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = api(async (event) => {
  const [v] = await db.select().from(vault).where(eq(vault.user_id, userId(event)));
  if (!v) throw new ApiError(401, { error: SIGN_IN_AGAIN });
  return wire(v);
});
