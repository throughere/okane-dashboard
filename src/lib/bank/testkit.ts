import { sql } from "drizzle-orm";
import { createDb } from "#lib/database/db.ts";
import { UAH } from "#lib/currency.ts";
import type { Docs, Kind, Rate, Store } from "#lib/engine/model.ts";

type Row = {
  id: string; kind: Kind; parent_id: string | null; ref_id: string | null; ext: string | null; v: number;
  data: unknown; created_at: Date; updated_at: Date;
};

export const dbUrl = process.env.POSTGRES_DATABASE_URL;

export async function loadStore(): Promise<{ store: Store; userId: string } | null> {
  if (!dbUrl) return null;
  const db = createDb(dbUrl);
  try {
    const users = (await db.execute(sql`select d.user_id from doc d join "user" u on u.id = d.user_id where u.email not like '%@okane.test' group by d.user_id order by count(*) desc limit 1`))
      .rows as { user_id: string }[];
    if (!users.length) return null;
    const userId = users[0].user_id;
    const rows = (await db.execute(sql`
      select id, kind, parent_id, ref_id, ext, v, case when kind = 'photo' then null else data end as data,
        created_at, updated_at
      from doc where user_id = ${userId} and sealed is null`)).rows as Row[];
    const docs: Docs = {};
    for (const r of rows) {
      const list = (docs[r.kind] ??= []) as unknown[];
      list.push({
        id: r.id,
        parentId: r.parent_id,
        refId: r.ref_id,
        ext: r.ext,
        v: r.v,
        body: r.data,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      });
    }
    const rates = (await db.execute(sql`
      select quote, day::text as day, rate::float8 as rate from fx_rate where base = ${UAH} order by quote, day`))
      .rows as Rate[];
    return { store: { docs, rates }, userId };
  } finally {
    await db.$client.end();
  }
}
