import { api, input, userId } from "#lib/server/api.ts";
import { approveLogin } from "#lib/server/cli/login.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const id = userId(event);
  const body = await input(event);
  await approveLogin(body.code, { id, email: event.locals.user!.email }, { epk: body.epk, sealed: body.sealed }, { ip: event.getClientAddress() });
  return { ok: true };
});
