import { eq, sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { api, bad, input, userId } from "#lib/server/api.ts";
import {
  authKey,
  checkVaultProof,
  kdf,
  lockVault,
  revokeSessions,
  salt,
  setPassword,
  verifyAuth,
  wire,
  wrapped,
} from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const uid = userId(event);
  const body = await input(event);
  const next = authKey(body.newAuthKey, "newAuthKey");
  const newSalt = salt(body.salt);
  const params = kdf(body.kdf);
  return db.transaction(async (tx) => {
    const v = await lockVault(tx, uid);
    await verifyAuth(tx, v, body, event.getClientAddress());
    let wrappedPassword: string | null = null;
    if (v.wrapped_password) {
      wrappedPassword = wrapped(body.wrappedPassword, "wrappedPassword");
      await checkVaultProof(v, body.vaultProof);
    } else if (body.wrappedPassword != null) throw bad("Encryption is off: there is no vault secret to wrap");
    await setPassword(tx, uid, next);
    const [row] = await tx
      .update(vault)
      .set({
        salt: newSalt,
        kdf: params,
        wrapped_password: wrappedPassword,
        epoch: sql`${vault.epoch} + 1`,
        updated_at: new Date(),
      })
      .where(eq(vault.user_id, uid))
      .returning();
    await revokeSessions(tx, uid, event.locals.session?.id ?? null);
    return wire(row);
  });
});
