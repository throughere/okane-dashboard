import { eq, sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, userId } from "#lib/server/api.ts";
import { vacuumDocs } from "#lib/server/vacuum.ts";
import { lockVault, wire } from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const { out, vacuum } = await db.transaction(async (tx) => {
    const v = await lockVault(tx, uid);
    if (v.mode !== "encrypting" && v.mode !== "decrypting")
      throw new ApiError(409, { error: "No switch is in progress.", mode: v.mode });
    const encrypting = v.mode === "encrypting";
    const left = await tx.execute(sql`
      select count(*)::int as n from doc where user_id = ${uid}
      and ${encrypting ? sql`sealed is null` : sql`sealed is not null`}`);
    const remaining = (left.rows[0] as { n: number }).n;
    if (remaining) {
      throw new ApiError(409, {
        error: encrypting ? "Some documents are still readable." : "Some documents are still sealed.",
        remaining,
      });
    }
    const [row] = await tx
      .update(vault)
      .set(
        encrypting
          ? { mode: "encrypted", updated_at: new Date() }
          : {
              mode: "standard",
              wrapped_password: null,
              wrapped_recovery: null,
              recovery_proof_hash: null,
              vault_proof_hash: null,
              epoch: sql`${vault.epoch} + 1`,
              updated_at: new Date(),
            },
      )
      .where(eq(vault.user_id, uid))
      .returning();
    return { out: wire(row), vacuum: encrypting };
  });
  if (vacuum) vacuumDocs();
  return out;
});
