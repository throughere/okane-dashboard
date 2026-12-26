import { api, input } from "#lib/server/api.ts";
import { pollLogin } from "#lib/server/cli/login.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = api(async (event) => pollLogin((await input(event)).poll));
