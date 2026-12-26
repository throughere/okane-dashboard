import { eq } from "drizzle-orm";
import { db } from "#lib/database/db-server.ts";
import { vault } from "#lib/database/schema/index.ts";
import { ApiError, api, input } from "#lib/server/api.ts";
import { TOO_MANY, limiter } from "#lib/server/limiter.ts";
import { email, fakeSalt, fakeWrapped, findUser } from "#lib/server/vault.ts";
import { KDF_DEFAULTS } from "#lib/crypto/index.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const address = email((await input(event)).email);
  const lim = limiter("recover", address, event.getClientAddress());
  if (lim.blocked() || lim.flooded()) throw new ApiError(429, { error: TOO_MANY });
  const u = await findUser(db, address);
  const [v] = u ? await db.select().from(vault).where(eq(vault.user_id, u.id)) : [];
  if (v?.wrapped_recovery && v.recovery_proof_hash) return { salt: v.salt, kdf: v.kdf, wrappedRecovery: v.wrapped_recovery };
  return { salt: v?.salt ?? fakeSalt(address), kdf: v?.kdf ?? { ...KDF_DEFAULTS }, wrappedRecovery: fakeWrapped(address) };
});
