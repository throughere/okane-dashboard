import { db } from "#lib/database/db-server.ts";
import { api, userId } from "#lib/server/api.ts";
import { refreshRates } from "#lib/server/rates.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  userId(event);
  return { added: await refreshRates(db) };
});
