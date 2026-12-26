import { db } from "#lib/database/db-server.ts";
import { ApiError, api, userId } from "#lib/server/api.ts";
import { getDoc } from "#lib/server/docs.ts";
import { isUuid } from "#lib/server/form.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const row = isUuid(event.params.id) ? await getDoc(db, uid, event.params.id, true) : null;
  const bytes = row?.kind === "photo" ? (row.sealed ?? row.bin) : null;
  if (!row || !bytes) throw new ApiError(404, { error: "Not found" });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "application/octet-stream",
      "cache-control": "private, no-store",
      "x-okane-body": row.sealed ? "sealed" : "readable",
      "x-okane-rev": String(row.rev),
    },
  });
});
