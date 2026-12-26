import { api, input, userId } from "#lib/server/api.ts";
import { denyLogin } from "#lib/server/cli/login.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  userId(event);
  denyLogin((await input(event)).code);
  return { ok: true };
});
