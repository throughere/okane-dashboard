import { db } from "#lib/database/db-server.ts";
import { ApiError, api, input } from "#lib/server/api.ts";
import { TOO_MANY, limiter } from "#lib/server/limiter.ts";
import { email, fakeSalt, findUser, findVault } from "#lib/server/vault.ts";
import { KDF_DEFAULTS } from "#lib/crypto/index.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const address = email((await input(event)).email);
  const lim = limiter("login", address, event.getClientAddress());
  if (lim.blocked() || lim.flooded()) throw new ApiError(429, { error: TOO_MANY });
  const u = await findUser(db, address);
  const v = u ? await findVault(db, u.id) : null;
  if (!v) return { salt: fakeSalt(address), kdf: { ...KDF_DEFAULTS } };
  return { salt: v.salt, kdf: v.kdf };
});
