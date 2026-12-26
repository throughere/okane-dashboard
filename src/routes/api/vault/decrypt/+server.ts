import { eq } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, input, userId } from "#lib/server/api.ts";
import { checkVaultProof, lockVault, verifyAuth, wire } from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const body = await input(event);
  return db.transaction(async (tx) => {
    const v = await lockVault(tx, uid);
    if (v.mode !== "encrypted" && v.mode !== "encrypting")
      throw new ApiError(409, { error: `Encryption is ${v.mode}.`, mode: v.mode });
    await verifyAuth(tx, v, body, event.getClientAddress());
    await checkVaultProof(v, body.vaultProof);
    const [row] = await tx
      .update(vault)
      .set({ mode: "decrypting", updated_at: new Date() })
      .where(eq(vault.user_id, uid))
      .returning();
    return wire(row);
  });
});
