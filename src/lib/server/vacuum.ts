import { sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { throttled } from "#lib/server/limiter.ts";

export const VACUUM_GAP = 10 * 60 * 1000;

export const vacuumDocs = throttled(() => db.execute(sql`vacuum doc`), VACUUM_GAP);
