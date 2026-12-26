import { eq, sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, input, userId } from "#lib/server/api.ts";
import { checkVaultProof, lockVault, proofDigest, verifyAuth, wire, wrapped } from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const body = await input(event);
  const wrappedRecovery = wrapped(body.wrappedRecovery, "wrappedRecovery");
  const hash = proofDigest(body.recoveryProofHash);
  return db.transaction(async (tx) => {
    const v = await lockVault(tx, uid);
    if (v.mode !== "encrypted" && v.mode !== "encrypting") throw new ApiError(409, { error: "Encryption is not on.", mode: v.mode });
    await verifyAuth(tx, v, body, event.getClientAddress());
    await checkVaultProof(v, body.vaultProof);
    const [row] = await tx
      .update(vault)
      .set({ wrapped_recovery: wrappedRecovery, recovery_proof_hash: hash, epoch: sql`${vault.epoch} + 1`, updated_at: new Date() })
      .where(eq(vault.user_id, uid))
      .returning();
    return wire(row);
  });
});
