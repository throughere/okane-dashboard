import { eq, sql } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, input } from "#lib/server/api.ts";
import { TOO_MANY, limiter } from "#lib/server/limiter.ts";
import {
  authKey,
  email,
  findUser,
  kdf,
  lockVault,
  matchesProof,
  revokeSessions,
  salt,
  setPassword,
  wrapped,
} from "#lib/server/vault.ts";
import type { RequestHandler } from "./$types";

const WRONG = "Email or recovery key is incorrect.";

export const POST: RequestHandler = api(async (event) => {
  const body = await input(event);
  const address = email(body.email);
  const lim = limiter("recover", address, event.getClientAddress());
  if (lim.blocked()) throw new ApiError(429, { error: TOO_MANY });
  const next = authKey(body.newAuthKey, "newAuthKey");
  const newSalt = salt(body.salt);
  const params = kdf(body.kdf);
  const wrappedPassword = wrapped(body.wrappedPassword, "wrappedPassword");
  const u = await findUser(db, address);
  const [v] = u ? await db.select().from(vault).where(eq(vault.user_id, u.id)) : [];
  const ok =
    !!u &&
    !!v?.wrapped_password &&
    (await matchesProof(body.recoveryProof, v.recovery_proof_hash)) &&
    (await matchesProof(body.vaultProof, v.vault_proof_hash));
  if (!ok) {
    lim.fail();
    throw new ApiError(403, { error: WRONG });
  }
  await db.transaction(async (tx) => {
    const locked = await lockVault(tx, u.id);
    if (
      locked.recovery_proof_hash !== v.recovery_proof_hash ||
      locked.vault_proof_hash !== v.vault_proof_hash ||
      !locked.wrapped_password
    )
      throw new ApiError(409, { error: "The vault changed. Try again." });
    await setPassword(tx, u.id, next);
    await tx
      .update(vault)
      .set({
        salt: newSalt,
        kdf: params,
        wrapped_password: wrappedPassword,
        wrapped_recovery: null,
        recovery_proof_hash: null,
        epoch: sql`${vault.epoch} + 1`,
        updated_at: new Date(),
      })
      .where(eq(vault.user_id, u.id));
    await revokeSessions(tx, u.id, null);
  });
  lim.clear();
  return { ok: true };
});
