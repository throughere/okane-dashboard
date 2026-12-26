import { db } from "#lib/database/db-server.ts";
import { api, input, userId } from "#lib/server/api.ts";
import { listDocs, modeOf, pageDocs, pageQuery, parseBatch, writeDocs } from "#lib/server/docs.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const q = pageQuery(event.url.searchParams);
  const mode = await modeOf(db, uid);
  if (q) return { mode, ...(await pageDocs(db, uid, q)) };
  return { mode, docs: await listDocs(db, uid) };
});

export const POST: RequestHandler = api(async (event) => {
  const uid = userId(event);
  return writeDocs(db, uid, parseBatch(await input(event)));
});
