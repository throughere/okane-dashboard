import { sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { api, userId } from "#lib/server/api.ts";
import { UAH } from "#lib/currency.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = api(async (event) => {
  userId(event);
  const r = await db.execute(sql`
    select quote, day::text as day, rate::float8 as rate from fx_rate
    where base = ${UAH} order by quote, day`);
  return { rates: r.rows as { quote: number; day: string; rate: number }[] };
}, { cached: true });
