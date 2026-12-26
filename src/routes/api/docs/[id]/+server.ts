import { db } from "#lib/database/db-server.ts";
import { ApiError, api, userId } from "#lib/server/api.ts";
import { getDoc, oneDoc } from "#lib/server/docs.ts";
import { isUuid } from "#lib/server/form.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const row = isUuid(event.params.id) ? await getDoc(db, uid, event.params.id) : null;
  if (!row) throw new ApiError(404, { error: "Not found" });
  return oneDoc(row);
});
