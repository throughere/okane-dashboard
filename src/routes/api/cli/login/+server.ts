import { ApiError, api, input } from "#lib/server/api.ts";
import { cliLoginLimiter } from "#lib/server/limiter.ts";
import { startLogin } from "#lib/server/cli/login.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => {
  const body = await input(event);
  const lim = cliLoginLimiter(event.getClientAddress());
  if (lim.blocked()) throw new ApiError(429, { error: "Too many sign-in attempts. Try again in 15 minutes." });
  lim.hit();
  const started = startLogin(body.publicKey, body.name);
  return { ...started, url: `${event.url.origin}/cli?code=${started.code}` };
});
