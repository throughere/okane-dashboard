import { eq, sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, input, userId } from "#lib/server/api.ts";
import { lockVault, proofDigest, verifyAuth, wire, wrapped } from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const body = await input(event);
  const wrappedPassword = wrapped(body.wrappedPassword, "wrappedPassword");
  const wrappedRecovery = wrapped(body.wrappedRecovery, "wrappedRecovery");
  const recoveryHash = proofDigest(body.recoveryProofHash);
  const vaultHash = proofDigest(body.vaultProofHash, "vaultProofHash");
  return db.transaction(async (tx) => {
    const v = await lockVault(tx, uid);
    if (v.mode !== "standard") throw new ApiError(409, { error: `Encryption is already ${v.mode}.`, mode: v.mode });
    await verifyAuth(tx, v, body, event.getClientAddress());
    const left = await tx.execute(sql`select 1 from doc where user_id = ${uid} and sealed is not null limit 1`);
    if (left.rows.length) throw new ApiError(409, { error: "Some documents are still sealed with an older key." });
    const [row] = await tx
      .update(vault)
      .set({
        mode: "encrypting",
        wrapped_password: wrappedPassword,
        wrapped_recovery: wrappedRecovery,
        recovery_proof_hash: recoveryHash,
        vault_proof_hash: vaultHash,
        updated_at: new Date(),
      })
      .where(eq(vault.user_id, uid))
      .returning();
    return wire(row);
  });
});
